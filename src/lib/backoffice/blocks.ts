import { text } from './notion';

// Notion blocks for the pages our agents write (briefs, reports).

export const heading = (content: string) => ({
  type: 'heading_3',
  heading_3: { rich_text: text(content) },
});

export const paragraph = (content: string) => ({
  type: 'paragraph',
  paragraph: { rich_text: text(content) },
});

export const bullet = (content: string) => ({
  type: 'bulleted_list_item',
  bulleted_list_item: { rich_text: text(content) },
});

export const quote = (content: string) => ({
  type: 'quote',
  quote: { rich_text: text(content) },
});
