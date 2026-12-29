/**
 * 通知を届けてくれる、ブラウザごとのサービス。上から Chrome(Android)、Safari(iPhone)、Firefox、Edge。
 * 送り先の URL は端末から届くので、ここに無いところ(家の中のサーバなど)へは送らないようにする。
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)+notify\.windows\.com$/,
];

export function isPushEndpoint(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const { protocol, hostname, port, username, password } = new URL(endpoint);
  return (
    protocol === "https:" && port === "" && username === "" && password === "" && PUSH_HOSTS.some((host) => host.test(hostname))
  );
}
