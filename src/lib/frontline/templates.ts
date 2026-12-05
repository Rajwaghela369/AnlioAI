import type { Language } from './types';

// Fixed texts the customer sees, in English and German. Other languages get English.

type Texts = {
  handOver: (who: string) => string;
  unclearImage: (who: string) => string;
  safeReply: string;
  safeReplyStarted: string;
  ourTeam: string;
  our: (role: string) => string;
  approved: (request: string) => string;
  rejected: (request: string) => string;
  finished: (request: string) => string;
  request: (type: string | null) => string;
  noteFromTeam: (note: string) => string;
};

const EN: Texts = {
  handOver: (who) => `I've passed this to ${who}. A colleague will reply to you here in this chat.`,
  unclearImage: (who) =>
    `I could not check your image clearly, so I've passed this to ${who}. A colleague will look at it and reply to you here.`,
  safeReply:
    "I can't confirm that myself, but I can pass it to our team, who decide on cases like this. Shall I do that?",
  safeReplyStarted:
    "I can't confirm the outcome myself. I've passed your request to our team; they decide on cases like this and will reply to you here.",
  ourTeam: 'our team',
  our: (role) => `our ${role}`,
  approved: (request) => `Good news: ${request} has been approved.`,
  rejected: (request) => `We have reviewed ${request}, and unfortunately it could not be approved.`,
  finished: (request) => `We have finished handling ${request}.`,
  request: (type) =>
    type && type !== 'Other' ? `your ${type.toLowerCase()} request` : 'your request',
  noteFromTeam: (note) => `Note from the team: ${note}`,
};

const DE: Texts = {
  handOver: (who) =>
    `Ich habe das an ${who} weitergegeben. Eine Kollegin oder ein Kollege antwortet Ihnen hier im Chat.`,
  unclearImage: (who) =>
    `Ich konnte Ihr Bild nicht eindeutig prüfen und habe das an ${who} weitergegeben. Eine Kollegin oder ein Kollege sieht es sich an und antwortet Ihnen hier.`,
  safeReply:
    'Das kann ich selbst nicht bestätigen, aber ich kann es an unser Team weitergeben, das über solche Fälle entscheidet. Soll ich das tun?',
  safeReplyStarted:
    'Das Ergebnis kann ich selbst nicht bestätigen. Ich habe Ihre Anfrage an unser Team weitergegeben; es entscheidet über solche Fälle und antwortet Ihnen hier.',
  ourTeam: 'unser Team',
  our: (role) => `unsere Ansprechperson (${role})`,
  approved: (request) => `Gute Nachricht: ${request} wurde genehmigt.`,
  rejected: (request) => `Wir haben ${request} geprüft und können sie leider nicht genehmigen.`,
  finished: (request) => `Wir haben ${request} abgeschlossen.`,
  request: () => 'Ihre Anfrage',
  noteFromTeam: (note) => `Hinweis vom Team: ${note}`,
};

export function textsFor(language: Language | undefined): Texts {
  return language === 'de' ? DE : EN;
}
