// Exclude standalone separators such as “16:9 / 480p” from attachment matches.
const imagePath = /@?(?:https?:\/\/|(?:file:\/\/)?(?:[a-z]:[\\/]|\\\\|~?\/(?!\s)|\.\.?[\\/]))[^\r\n"'<>|。！？；，]*?\.(?:jpe?g|png|webp|gif|bmp|tiff?|heic|avif)\b(?:\?[^\s"'<>|。！？；，]*)?/giu;

export function referenceText(text:string) {
  return text.replace(imagePath,'[参考图]');
}
