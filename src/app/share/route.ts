import { SHARED_PAGE } from "@/features/import/shared";

/**
 * Android の共有は、ふだん Service Worker が端末の中で受け取るので、ここには届かない。
 * Service Worker が動いていないときだけ届く。中身は受け取らず、手で入れられる画面を開く。
 */
export const POST = () => new Response(null, { status: 303, headers: { Location: SHARED_PAGE } });
