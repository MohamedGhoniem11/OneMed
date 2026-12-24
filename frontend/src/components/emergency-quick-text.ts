import cards from '../data/emergency-quick-text.json';
import type { ResponderLanguage } from '../api/emergency-stream';

// Public educational text only. There is no token, profile or private field in this snapshot.
export function publicQuickAnswer(key: string, language: ResponderLanguage) {
  return cards.find(row => row.key === key && row.language === language);
}
export function exactPublicQuickText(text: string, language: ResponderLanguage) {
  return cards.some(row => row.language === language && row.text === text);
}
