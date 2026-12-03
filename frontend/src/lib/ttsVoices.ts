// ttsVoices.ts
//
// 本地 TTS 的预置音色列表与语言判断辅助。

export interface LocalTtsVoiceInfo {
  id: string
  lang: string
  gender: 'female' | 'male'
}

export const SUPERTONIC_VOICES: LocalTtsVoiceInfo[] = Array.from({ length: 10 }, (_, i) => ({
  id: String(i),
  lang: '*',
  gender: i <= 4 ? 'female' : 'male',
}))

/** 粗略判断文本是否为英文（非空白字符里几乎没有 CJK 即视为英文）。 */
export function isEnglishText(text: string): boolean {
  const chars = [...text.replace(/\s/g, '')]
  if (chars.length === 0) return false
  const cjk = chars.filter((c) => {
    const u = c.codePointAt(0) ?? 0
    return (u >= 0x4e00 && u <= 0x9fff) || (u >= 0x3400 && u <= 0x4dbf)
  }).length
  return cjk * 10 <= chars.length * 3
}
