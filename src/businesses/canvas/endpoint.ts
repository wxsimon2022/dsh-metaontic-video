export function registerCanvasEndpoint(ctx, route: string, factory: (scope: any) => {
  readImage?(id:string):Promise<{bytes:Buffer; mime:string}>;
  fetch(request: Request): Promise<Response>; dispose(): void;
}) {
  return ctx.inject(['webServer'], scope => {
    if (typeof scope.webServer?.register !== 'function') return;
    const service = factory(scope);
    const dispose = scope.webServer.register({
      kind:'exact', path:route,
      async handler(req, res) {
        let response: Response;
        try {
          if (req.method==='GET' && service.readImage) {
            const site=req.headers['sec-fetch-site'];
            const id=new URL(req.url,'http://localhost').searchParams.get('id');
            if (!id || (site && !['none','same-origin'].includes(site))) {
              response=Response.json({}, {status:403});
            } else {
              try {
                const {bytes,mime}=await service.readImage(id);
                res.statusCode=200;
                res.setHeader('content-type',mime);
                res.setHeader('cache-control','private, no-store');
                res.setHeader('x-content-type-options','nosniff');
                res.setHeader('cross-origin-resource-policy','same-origin');
                res.end(bytes);
                return;
              } catch {
                response=Response.json({message:'原图不可用，请重新上传。'}, {status:404});
              }
            }
          } else if (req.method !== 'POST') {
            response = Response.json({ message:'画布服务需要 POST 请求。' }, { status:405 });
          } else {
            const chunks: Buffer[] = [];
            let size = 0;
            for await (const chunk of req) {
              const bytes = Buffer.from(chunk);
              size += bytes.length;
              if (size > 60000) break;
              chunks.push(bytes);
            }
            if (size > 60000) {
              response = Response.json({ message:'画布请求内容过长。' }, { status:413 });
            } else {
              const protocol = req.socket?.encrypted ? 'https:' : 'http:';
              response = await service.fetch(new Request(new URL(route, protocol + '//' + req.headers.host), {
                method:'POST', headers:req.headers, body:Buffer.concat(chunks).toString('utf8'),
              }));
            }
          }
        } catch {
          response = Response.json({ message:'Harness 画布服务请求无法读取。' }, { status:400 });
        }
        res.statusCode = response.status;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.setHeader('cache-control', 'no-store');
        res.end(await response.text());
      },
    });
    return () => { service.dispose(); dispose?.(); };
  });
}
