import { DurableObject } from 'cloudflare:workers';

const TARGET_INSTANCES = 3;
const BATCH_SIZE = 1;
const ALARM_DELAY = 5_000;

export class PoolManager extends DurableObject<Env> {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);

		this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS containers (id TEXT PRIMARY KEY);');

		this.ctx.blockConcurrencyWhile(async () => {
			console.log('Seting Alarm');
			await this.ctx.storage.deleteAlarm();
			await this.ctx.storage.setAlarm(Date.now());
		});
	}

	async reportStopped(id: string) {
		console.log(`Report Stopped container: ${id}`);
		this.ctx.storage.sql.exec(`DELETE FROM containers WHERE id = ?`, id);
		if (!(await this.ctx.storage.getAlarm())) {
			await this.ctx.storage.setAlarm(Date.now() + ALARM_DELAY);
		}
	}

	async getInstance() {
		const { done, value } = this.ctx.storage.sql.exec<{ id: string }>(`SELECT id FROM containers LIMIT 1`).next();

		let containerId;

		if (!done) {
			containerId = value.id;
		} else {
			containerId = await this.startContainer();
		}

		this.ctx.storage.sql.exec(`DELETE FROM containers WHERE id = ?`, containerId);

		if (!(await this.ctx.storage.getAlarm())) {
			console.log('Setting alarm');
			await this.ctx.storage.setAlarm(Date.now() + ALARM_DELAY);
		}

		const id = this.env.POOL_CONTAINER.idFromString(containerId);
		const container = this.env.POOL_CONTAINER.get(id);
		await container.clearKeepAlive();

		return container.id.toString();
	}

	public async alarm(alarmInfo?: AlarmInvocationInfo): Promise<void> {
		await this.maintainPool();
	}

	private async maintainPool() {
		const { count } = this.ctx.storage.sql.exec<{ count: number }>(`SELECT COUNT(*) as count FROM containers`).one();

		if (count >= TARGET_INSTANCES) {
			return;
		}

		const num = Math.min(TARGET_INSTANCES - count, BATCH_SIZE);
		await Promise.all(new Array(num).fill(0).map(() => this.startContainer()));

		await this.ctx.storage.setAlarm(Date.now() + ALARM_DELAY);
	}

	async startContainer(location?: DurableObjectLocationHint) {
		console.log(`Attempting to start container in location: ${location}`);

		const containerId = this.env.POOL_CONTAINER.idFromName(`/container/${crypto.randomUUID()}`);

		try {
			const container = this.env.POOL_CONTAINER.get(containerId, { locationHint: location });
			const startTime = performance.now();
			await container.init(this.ctx.id.toString());
			await this.ctx.storage.sql.exec(`INSERT INTO containers (id) VALUES (?)`, containerId.toString());
			const endTime = performance.now();
			const duration = endTime - startTime;

			console.log(`Started container in ${duration}ms`, containerId.toString());
		} catch (error) {
			console.error(`Failed to start container`, error, containerId.toString());

			throw error;
		}

		return containerId.toString();
	}
}
