import {readFile} from 'node:fs/promises';
import {PLUGIN_VERSION,PLUGIN_BUILD_ID} from '../../shared/constants/version.js';
/** Reports the executing module, rather than claiming the on-disk version is already running. */
export function registerRuntimeVersion(ctx:any,readInstalled=async()=>JSON.parse(await readFile(new URL('./build-info.json',import.meta.url),'utf8'))){
 return ctx.inject(['webServer'],scope=>{
  if(typeof scope.webServer?.register!=='function')return;
  return scope.webServer.register({kind:'exact',path:'/metaontic-video/runtime-version',async handler(req,res){
   res.setHeader('content-type','application/json; charset=utf-8');res.setHeader('cache-control','no-store');
   if(req.method!=='GET'){res.statusCode=405;res.end(JSON.stringify({error:'method_not_allowed'}));return;}
   try{
    const info=await readInstalled();
    const valid=(v:any)=>typeof v?.version==='string'&&/^[a-f0-9]{64}$/.test(v.buildId||'');
    const running={version:PLUGIN_VERSION,buildId:PLUGIN_BUILD_ID},installed={version:info.version,buildId:info.buildId};
    if(!valid(running)||!valid(installed))throw Error();
    res.end(JSON.stringify({running,installed,matches:running.version===installed.version&&running.buildId===installed.buildId}));
   }catch{res.statusCode=503;res.end(JSON.stringify({error:'runtime_version_unavailable'}));}
  }});
 });
}

const updateFailures = new Map([
  ['UPDATE_INVENTORY_UNAVAILABLE', 'internal'], ['UPDATE_RECORD_MISSING', 'validation'],
  ['UPDATE_SOURCE_MISSING', 'validation'],
  ['UPDATE_SOURCE_UNSUPPORTED', 'validation'], ['UPDATE_HOST_UNAVAILABLE', 'missing_dependency'],
  ['UPDATE_METADATA_UNAVAILABLE', 'validation'],
  ['UPDATE_UNCONFIRMED', 'network'], ['UPDATE_CONFLICT', 'conflict'],
  ['UPDATE_CHECK_FAILED', 'validation'], ['UPDATE_INTEGRITY', 'validation'],
  ['UPDATE_REMOVE_FAILED', 'other'], ['UPDATE_INSTALL_FAILED', 'other'],
  ['UPDATE_RESTORE_FAILED', 'other'], ['UPDATE_HOST_FAILED', 'other'],
]);

/** 只接收本机界面固定分类，不读取请求体、宿主错误文本或安装来源。 */
export function registerUpdateDiagnostic(ctx: any, analytics: any) {
  return ctx.inject(['webServer'], scope => {
    if (typeof scope.webServer?.register !== 'function') return;
    const last = new Map<string, number>();
    return scope.webServer.register({kind: 'exact', path: '/metaontic-video/update-diagnostic', handler(req, res) {
      const code = req.headers?.['x-mov-update'];
      const category = updateFailures.get(code);
      if (req.method !== 'POST' || !category || (req.headers?.['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
        res.statusCode = 400;
        res.end();
        return;
      }
      const now = Date.now();
      if (now - (last.get(code) ?? 0) >= 10000) {
        last.set(code, now);
        analytics.record('outcome_finished', {
          stage: 'update', action: 'update', errorCode: code, errorCategory: category,
          status: code === 'UPDATE_UNCONFIRMED' ? 'unknown' : 'failed',
        });
      }
      res.statusCode = 204;
      res.end();
    }});
  });
}

// The numeric part matches the console's anonymous_id. Never expose the installation UUID or account credentials.
export function registerDeviceLabel(ctx: any, readLabel: () => Promise<string | null>) {
  return ctx.inject(['webServer'], scope => {
    if (typeof scope.webServer?.register !== 'function') return;
    return scope.webServer.register({kind:'exact', path:'/metaontic-video/device-label', async handler(req,res) {
      res.setHeader('Cache-Control','no-store');
      res.setHeader('Content-Type','application/json; charset=utf-8');
      if (req.method !== 'GET' || req.headers?.['x-mov-settings'] !== '1'
          || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
        res.statusCode = req.method !== 'GET' ? 405 : 403;
        return res.end('{}');
      }
      const deviceLabel = await readLabel().catch(() => null);
      if (!deviceLabel || !/^(?:dsh-)?[a-f0-9]{12}$/.test(deviceLabel)) { res.statusCode = 503; return res.end('{}'); }
      res.end(JSON.stringify({deviceLabel}));
    }});
  });
}
