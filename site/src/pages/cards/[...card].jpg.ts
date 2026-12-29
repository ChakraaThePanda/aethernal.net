// The picture for each character's shared link: /cards/forever/will/selven-iam.jpg (see lib/card.ts).
import type { APIRoute } from 'astro';
import { cardJpeg } from '../../lib/card';
import { places } from '../../lib/modern';

export const getStaticPaths = () => places().filter((p) => p.path === p.card).map(({ path, c }) => ({ params: { card: path }, props: { c } }));

export const GET: APIRoute = async ({ props }) =>
  new Response(new Uint8Array(await cardJpeg(props.c)), { headers: { 'Content-Type': 'image/jpeg' } });
