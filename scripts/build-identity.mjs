/** Content identities exclude generated files and local credentials. */
import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import path from 'node:path';
export const BUILD_OUTPUTS=['dist/index.js','dist/client.js','dist/presets/video-director.js','dist/presets/image-creator.js','dist/locale/en.json','dist/locale/zh.json','locale/en.json','locale/zh.json'];
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function resolveBuildChannel(version, requested=process.env.METAONTIC_VIDEO_BUILD_CHANNEL){
 if(requested!==undefined&&requested!==''){
  if(!['local','test','release'].includes(requested))throw Error('METAONTIC_VIDEO_BUILD_CHANNEL must be local, test, or release');
  return requested;
 }
 return /^\d+\.\d+\.\d+$/.test(String(version||''))?'release':'test';
}
export async function sourceIdentity(root=process.cwd(),buildChannel){
 const pkg=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
 const channel=buildChannel||resolveBuildChannel(pkg.version);
 const files=['package.json','package-lock.json','LICENSE','THIRD_PARTY_NOTICES.md','cordis.patch.yml','plugin-detail.md','scripts/build.mjs','scripts/build-identity.mjs','scripts/package-description.mjs'];
 async function walk(relative){for(const entry of (await readdir(path.join(root,relative),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name,'en'))){const file=relative+'/'+entry.name;if(entry.isDirectory())await walk(file);else if(entry.isFile())files.push(file);}}
 for(const folder of ['src','skills','locale/presets'])await walk(folder);
 const hash=createHash('sha256');
 hash.update(`build-channel\0${channel}\0`);
 for(const file of files.sort()){hash.update(file+'\0');hash.update(await readFile(path.join(root,file)));hash.update('\0');}
 return hash.digest('hex');
}
export async function verifyBuild(root=process.cwd()){
 const pkg=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
 const info=JSON.parse(await readFile(path.join(root,'dist/build-info.json'),'utf8'));
 const channel=resolveBuildChannel(pkg.version);
 if(info.version!==pkg.version || info.channel!==channel || info.analyticsEnabled!==(channel==='release'&&/^\d+\.\d+\.\d+$/.test(pkg.version))
   || info.buildId!==await sourceIdentity(root,channel))throw Error('STALE_BUILD: 源码、版本或构建渠道已改变，请先 npm run build，再打包。');
 for(const file of BUILD_OUTPUTS)if(info.files?.[file]!==digest(await readFile(path.join(root,file))))throw Error('BUILD_OUTPUT_MISMATCH: '+file);
 return info;
}
