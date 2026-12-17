import * as http from 'node:http';

export interface HttpResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

/**
 * As URLs presignadas usam o host público (localhost:9000), inalcançável de
 * dentro do container. Conectamos no endpoint interno preservando o header
 * Host assinado.
 */
export function presignedRequest(
  url: string,
  method: string,
  extraHeaders: Record<string, string> = {},
  body?: Buffer,
): Promise<HttpResult> {
  const target = new URL(url);
  const internal = new URL(process.env.STORAGE_ENDPOINT as string);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: internal.hostname,
        port: internal.port,
        path: target.pathname + target.search,
        method,
        headers: { Host: target.host, ...extraHeaders },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode as number,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}
