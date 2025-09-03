import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { prettyJSON } from 'hono/pretty-json';
import z from 'zod';
import { studio } from '@outerbase/browsable-durable-object';

export { PoolManager } from './durable/pool-manager';
export { PoolContainer } from './durable/pool-container';

const app = new OpenAPIHono<{ Bindings: Env }>({
	strict: true,
	defaultHook: (result, c) => {
		if (!result.success) {
			console.log(result.error.errors);
			return c.json(
				{
					ok: false,
					errors: result.error.errors,
				},
				422
			);
		}
	},
});

app.use(prettyJSON());

app.notFound((c) => {
	return c.json(
		{
			ok: false,
			errors: ['Not Found'],
		},
		404
	);
});

app.doc31('/openapi', {
	openapi: '3.1.0',
	info: {
		version: '1.0.0',
		title: 'Container Manager',
	},
});

app.openapi(
	createRoute({
		method: 'post',
		path: '/container',
		request: {
			body: {
				required: false,
				content: {
					'application/json': {
						schema: z.object({
							maxLifetimeInSeconds: z.number().int().min(1).max(3600).optional(),
						}),
					},
				},
			},
		},
		responses: {
			200: {
				description: 'Test started',
				content: {
					'application/json': {
						schema: z.object({
							pool: z.object({
								name: z.string(),
								id: z.string(),
							}),
							instance: z.object({
								id: z.string(),
							}),
						}),
					},
				},
			},
		},
	}),
	async (c) => {
		const { maxLifetimeInSeconds } = c.req.valid('json');

		const numPools = parseInt(c.env.NUM_POOLS, 10);

		const randomPool = Math.floor(Math.random() * numPools);
		const poolName = `pool-${randomPool}`;

		const id = c.env.POOL_MANAGER.idFromName(poolName);
		const stub = c.env.POOL_MANAGER.get(id);
		const instanceId = await stub.getInstance({ maxLifetimeInSeconds });

		return c.json({
			pool: {
				name: poolName,
				id: id.toString(),
			},
			instance: {
				id: instanceId,
			},
		});
	}
);

app.all('/studio', (c) => {
	return studio(c.req.raw, c.env.POOL_MANAGER, {});
});

app.all('/container/:id', (c) => {
	const containerId = c.req.param('id');

	const id = c.env.POOL_CONTAINER.idFromString(containerId);
	const container = c.env.POOL_CONTAINER.get(id);
	return container.fetch(c.req.raw);
});

export default {
	fetch(request, env) {
		return app.fetch(request, env);
	},
} satisfies ExportedHandler<Env>;
