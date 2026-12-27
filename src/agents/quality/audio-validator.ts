import { soundTracks, type SoundDesignSpecification } from '../audio/audio-timeline.js';
import { scheduleDialogue } from '../audio/dialogue-scheduler.js';
import { pronunciationHints, type PronunciationEntry } from '../audio/pronunciation-dictionary.js';

const voiced = (track: string) => track === 'dialogue' || track === 'narration';
const text = (value: unknown) => typeof value === 'string' && Boolean(value.trim()) && !/[\r\n<>]/.test(value);
const fields = ['mixing_intent', 'continuity', 'overlap_reason'] as const;
const tracks = new Set(soundTracks);

export function validateAudio(stage: string, value: any, state: any) {
  if (stage === 'assets') {
    const old = state.artifacts.assets;
    for (const character of value.characters || []) {
      const voice = character.voice_profile;
      const locked = voice?.locked_attributes;
      if (locked !== undefined && (!Array.isArray(locked) ||
          locked.some(key => !['language','accent','pitch','timbre','speaking_style'].includes(key) || !text(voice[key]))))
        throw Error(`INVALID_VOICE_LOCK:${character.character_id} 的 locked_attributes 必须是字段名数组，只接受已填写的 language、accent、pitch、timbre、speaking_style。只锁定已明确确认的声音要求。`);
      if (old && Number.isInteger(state.artifacts.script?.revision) && old.source_revisions?.script === state.artifacts.script.revision) {
        const before = old.data.characters?.find(actor => actor.character_id === character.character_id)?.voice_profile;
        if (Array.isArray(before?.locked_attributes) && before.locked_attributes.some(key =>
          !locked?.includes(key) || voice[key] !== before[key]))
          throw Error('AUDIO_LOCKED_VOICE:' + character.character_id);
      }
    }
  }
  if (stage === 'script' && value.pronunciation_dictionary !== undefined) {
    const dictionary = value.pronunciation_dictionary as PronunciationEntry[];
    const lines = value.dialogue || [];
    if (!Array.isArray(dictionary) || dictionary.length > 100 || dictionary.some(row =>
      !text(row?.original_text) || !text(row?.pronunciation) || !['user','verified','inferred','unconfirmed'].includes(row?.source) ||
      (row.dialogue_id !== undefined && !lines.some(line => line.dialogue_id === row.dialogue_id && line.exact_text.includes(row.original_text)))))
      throw Error('INVALID_PRONUNCIATION_DICTIONARY');
    for (const line of lines) pronunciationHints(dictionary, line.dialogue_id, line.exact_text);
  }
  if (stage !== 'shots' || !Array.isArray(value.shots)) return;
  const dialogue = state.artifacts.script?.data?.dialogue || [];
  const lines = new Map<string, any>(dialogue.map(line => [line.dialogue_id, line]));
  const sceneOrders = new Map<string, string[]>();
  for (const scene of state.artifacts.script?.data?.scenes || []) {
    const refs = scene.beats?.filter(beat => typeof beat?.dialogue_ref === 'string').map(beat => beat.dialogue_ref);
    sceneOrders.set(scene.scene_id, refs?.length ? refs : dialogue.filter(line => line.scene_id === scene.scene_id).map(line => line.dialogue_id));
  }
  const sceneCursor = new Map<string, number>();
  const voices = new Map<string, any>((state.artifacts.assets?.data?.characters || []).map(actor => [actor.character_id, actor.voice_profile]));
  const assigned = new Set<string>();
  for (const shot of value.shots) {
    if (shot.sound_design === undefined) continue;
    const design = shot.sound_design as SoundDesignSpecification;
    if (!design || typeof design !== 'object' || Array.isArray(design) ||
        (design.strategy !== undefined && !['native','silent','external'].includes(design.strategy)) ||
        fields.some(key => design[key] !== undefined && !text(design[key])) ||
        [design.no_music, design.ambience_only].some(flag => flag !== undefined && typeof flag !== 'boolean'))
      throw Error('INVALID_SOUND_DESIGN:' + shot.shot_id);
    if (design.strategy === 'external') throw Error('AUDIO_EXTERNAL_UNSUPPORTED:当前未接入独立语音或口型生成服务。');
    const cues = design.cues === undefined ? [] : design.cues;
    if (!Array.isArray(cues) || cues.length > 100) throw Error('INVALID_AUDIO_CUES:' + shot.shot_id);
    const referenced = new Map<string, any>();
    for (const [index,cue] of cues.entries()) {
      if (!cue || !tracks.has(cue.track) || !Number.isSafeInteger(cue.start_ms) || !Number.isSafeInteger(cue.end_ms) ||
          cue.start_ms < 0 || cue.end_ms <= cue.start_ms || cue.end_ms > shot.end_ms - shot.start_ms ||
          (cue.pause_ms !== undefined && (!Number.isSafeInteger(cue.pause_ms) || cue.pause_ms < 0)) ||
          (cue.rate !== undefined && (!Number.isFinite(cue.rate) || cue.rate < 1 || cue.rate > 8)) ||
          [cue.performance, cue.sound, cue.action].some(value => value !== undefined && !text(value)) ||
          (cue.lip_sync !== undefined && typeof cue.lip_sync !== 'boolean'))
        throw Object.assign(Error(`INVALID_AUDIO_CUE:镜头 ${shot.shot_id} 的第 ${index+1} 个音频提示无效。track 可选 ${soundTracks.join('、')}。起止时间使用镜头内相对毫秒，0 ≤ start_ms < end_ms ≤ ${shot.end_ms-shot.start_ms}。pause_ms 为非负整数，rate 为 1–8，lip_sync 为布尔值，描述使用单行非空文本。`),
          {shotId:shot.shot_id,field:'sound_design.cues['+index+']'});
      if (design.strategy === 'silent' || (design.ambience_only && cue.track !== 'ambience') || (design.no_music && cue.track === 'music'))
        throw Error('AUDIO_LOCKED_MODE_CONFLICT:' + shot.shot_id + '：音轨与声音设置冲突。保留原稿台词；有口播时使用 native 并关闭 ambience_only，仅禁配乐时使用 no_music。');
      if (voiced(cue.track)) {
        const line = lines.get(cue.dialogue_id);
        if (!line || !shot.dialogue_refs?.includes(cue.dialogue_id) || assigned.has(cue.dialogue_id) ||
            (cue.track === 'dialogue' && !shot.character_ids?.includes(line.speaker_id)) ||
            (cue.lip_sync && (cue.track !== 'dialogue' || !shot.character_ids?.includes(line.speaker_id))) ||
            (cue.listener_ids !== undefined && (!Array.isArray(cue.listener_ids) ||
              cue.listener_ids.some(id => id === line.speaker_id || !shot.character_ids?.includes(id)))))
          throw Error('AUDIO_DIALOGUE_REFERENCE:' + shot.shot_id);
        const voice = voices.get(line.speaker_id);
        if (Array.isArray(voice?.locked_attributes) && ['language', 'accent'].some(key =>
            voice.locked_attributes.includes(key) && line[key] !== undefined && voice[key] !== line[key]))
          throw Error('AUDIO_LOCKED_LANGUAGE_CONFLICT:' + shot.shot_id + ':' + cue.dialogue_id);
        assigned.add(cue.dialogue_id);
        referenced.set(cue.dialogue_id, { ...line, language: line.language || voice?.language });
      } else {
        if (!text(cue.sound) || (cue.track === 'foley' && !text(cue.action)) || cue.dialogue_id !== undefined || cue.lip_sync)
          throw Error('INVALID_AUDIO_EFFECT:' + shot.shot_id);
      }
    }
    const ordered = scheduleDialogue(cues, referenced, Boolean(design.overlap_reason || shot.performance?.overlap_dialogue_reason), shot.shot_id);
    const indices = ordered.map(cue => shot.dialogue_refs.indexOf(cue.dialogue_id));
    if (indices.some((index, i) => i > 0 && index < indices[i - 1])) throw Error('AUDIO_DIALOGUE_ORDER:' + shot.shot_id);
    const order = sceneOrders.get(shot.scene_id) || [];
    for (const cue of ordered) {
      const index = order.indexOf(cue.dialogue_id);
      if (index < 0) continue;
      if (index < (sceneCursor.get(shot.scene_id) ?? -1)) throw Error('AUDIO_DIALOGUE_ORDER:' + shot.shot_id);
      sceneCursor.set(shot.scene_id, index);
    }
    if (shot.dialogue_refs?.length && (design.ambience_only || design.strategy === 'silent'))
      throw Error('AUDIO_LOCKED_MODE_CONFLICT:' + shot.shot_id + '：音轨与声音设置冲突。保留原稿台词；有口播时使用 native 并关闭 ambience_only，仅禁配乐时使用 no_music。');
  }
}
