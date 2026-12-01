import { html } from 'hono/html'
import type { Context } from 'hono'
import type { Env, FocusMode, FocusUpdate } from './types'
import focusModes from '../static/focus-icons.json'

const knownModes = new Set(focusModes.map((mode: FocusMode) => mode.name))

type StatusPageProps = {
	domain: string
	statusName: string
	statusImageURL: string
	faviconURL: string
}

const Page = ({ domain, statusName, statusImageURL, faviconURL }: StatusPageProps) => html`
<!DOCTYPE html>
<html lang="en">
<head>
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<meta charset="utf-8">
	<title>${domain}</title>
	<link rel="icon" type="image/svg+xml" href="${faviconURL}">
	<link href="style.css" rel="stylesheet" />
</head>
	<body>
		<div>
			<img
			  src="${statusImageURL}"
			  alt="${statusName}"
			  />
			  <!-- <p>${statusName}</p> -->
		</div>
	</body>
</html>
`

type NotFoundPageProps = {
	message: string
}

const NotFoundPage = ({ message }: NotFoundPageProps) => html`<code>${message}</code>`

export async function returnNotFoundPage(c: Context<{ Bindings: Env }>): Promise<Response> {
	return c.html(NotFoundPage({ message: "dust" }), 200);
}

export async function returnStatusPage(c: Context<{ Bindings: Env }>) {
	const { results } = await c.env.DB.prepare(
		"SELECT focus FROM focus_updates ORDER BY timestamp DESC LIMIT 1"
	).all<FocusUpdate>();
	const focus: string | undefined = results[0]?.focus;
	let statusName: string, statusImageURL: string, faviconURL: string;
	if (results.length === 0) {
		// No data in the database at all: show Unknown.
		statusName = "Unknown";
		statusImageURL = "img/Unknown/regular.svg";
		faviconURL = "img/Unknown/black.svg";
	} else if (!focus || focus == 'null') {
		// No focus active: show Available.
		statusName = "Available";
		statusImageURL = "img/Available/regular.svg";
		faviconURL = "img/Available/black.svg";
	} else if (knownModes.has(focus)) {
		statusName = focus;
		statusImageURL = `img/${focus}/regular.svg`;
		faviconURL = `img/${focus}/black.svg`;
	} else {
		// Unknown focus mode: show Unknown.
		statusName = focus;
		statusImageURL = "img/Unknown/regular.svg";
		faviconURL = "img/Unknown/black.svg";
	}
	return c.html(Page({ domain: new URL(c.req.url).hostname, statusName, statusImageURL, faviconURL }));
}
