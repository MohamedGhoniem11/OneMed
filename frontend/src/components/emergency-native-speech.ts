type Language = 'ar' | 'en';

function tag(v: SpeechSynthesisVoice) { return v.lang?.trim().replace(/_/g,'-') ?? ''; }
export function matchesSpeechLanguage(v: SpeechSynthesisVoice, language: Language) {
  return (language === 'ar' ? /^(?:ar|arb|arz)(?:-|$)/i : /^en(?:-|$)/i).test(tag(v));
}
export function localEmergencyVoice(voices: readonly SpeechSynthesisVoice[], language: Language) {
  const choices = voices.filter(v => v.localService === true && matchesSpeechLanguage(v,language));
  return (language === 'ar' && choices.find(v => /^(?:ar-eg|arz)(?:-|$)/i.test(tag(v)))) ||
    choices.find(v => v.default) || choices[0];
}

// Leave clinical numbers, decimals and units alone. Only pronounce 123 as separate
// digits when the surrounding phrase identifies it as the emergency telephone number.
export function speechParts(text: string, language: Language): string[] {
  const spoken = text.replace(/((?:\b(?:call|dial|phone|ring)(?:\s+(?:the|an|egyptian|emergency|ambulance|services?|on|at)){0,6}|(?:اتصل|اتصلي|اتصلوا|كلم|كلّم|اطلب)(?:\s+(?:بالإسعاف|بالاسعاف|الإسعاف|الاسعاف|رقم|على|الطوارئ)){0,4}|(?:ambulance|emergency services|الإسعاف|الاسعاف|الطوارئ))[\s:：(]*)(?:123|١٢٣)(?![\d٠-٩]|[.٫][\d٠-٩])/giu,
    (_match, lead: string) => lead + (language === 'ar' ? 'واحد، اتنين، تلاتة' : 'one, two, three'));
  const result: string[] = [];
  for (const line of spoken.trim().split(/\n+/)) {
    // Keep sentences short and preserve decimals; avoid RegExp lookbehind on older iOS.
    let piece = '';
    for (const word of line.split(/\s+/).filter(Boolean)) {
      if (piece && (piece.length + word.length > 178 || /[.!?؟؛]$/u.test(piece))) {
        result.push(piece); piece = '';
      }
      piece += (piece ? ' ' : '') + word;
    }
    if (piece) result.push(piece);
  }
  return result;
}
