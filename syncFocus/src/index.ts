import { Hono } from 'hono'
import type { Env, FocusUpdate } from './types'
import { returnStatusPage, returnNotFoundPage } from './page';

type FocusBody = { focus?: string }

const app = new Hono<{ Bindings: Env }>();

app.get('/api/v1/focus', async (c) => {
	const { results } = await c.env.DB
		.prepare("SELECT focus FROM focus_updates ORDER BY timestamp DESC LIMIT 1")
		.all<FocusUpdate>();
	const focus: string = results[0]?.focus ?? "null";
	return c.text(focus, 200);
});

app.post('/api/v1/focus', async (c) => {
	const body = await c.req.json<FocusBody>();
	if (c.req.header('x-api-key') && c.req.header('x-api-key') == c.env.API_KEY && body.focus) {
		await c.env.DB.prepare(
			"INSERT INTO focus_updates (timestamp, focus) VALUES (?, ?)"
		).bind(Date.now(), body.focus).run();
		return c.text('ok good. all good buddy.', 200);
	} else{
		return c.text('no no no bad very bad awful. i hate you.', 400);
	}
});

app.get('/', await returnStatusPage);

// Static assets are served by the Workers Assets binding before the worker
// runs. Anything that reaches here (no asset, no route) gets the 404 page,
// same as before.
app.notFound(await returnNotFoundPage);

export default app
