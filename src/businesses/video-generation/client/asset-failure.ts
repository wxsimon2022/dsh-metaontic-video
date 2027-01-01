export function assetFailureText(t: (key:string)=>string, error: any) {
  const code = error?.message;
  if (code === 'unsupported_asset') return t('assetError_unsupported_media');
  if (code === 'batch_too_large') return t('assetError_batch_too_large');
  if (code === 'too_many_assets') return t('studioUploadLimit');
  return t(['workspace_required','workspace_unavailable','workspace_not_registered','asset_too_large',
    'unsupported_media','asset_directory_invalid','asset_access_denied','asset_disk_full','asset_upload_incomplete'].includes(code)
    ? 'assetError_'+code : 'assetUploadFailed');
}
