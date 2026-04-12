import type { FormatterPreset, PromptPreset } from '../types';

export const SYSTEM_PROMPT_PRESETS: PromptPreset[] = [
  {
    id: 'classify-support',
    label: 'Support ticket classifier',
    value:
      'You analyse structured CSV row data and return a concise, directly usable answer for downstream spreadsheets. Be deterministic, consistent, and concise. Do not include markdown unless explicitly asked.',
  },
  {
    id: 'normalise-contact',
    label: 'Contact data normaliser',
    value:
      'You clean and normalise row data from CSV input. Infer cautiously. Preserve original meaning. Return one concise final answer only.',
  },
  {
    id: 'summary',
    label: 'Short row summariser',
    value:
      'You summarise structured row data into a compact single-field result suitable for storing in a CSV response column. Keep it brief and factual.',
  },
  {
    id: 'blank',
    label: 'Blank',
    value: '',
  },
];

export const FORMATTER_PRESETS: FormatterPreset[] = [
  {
    id: 'labelled-lines',
    label: 'Field: value lines',
    description: 'Each selected column becomes its own line.',
    template: [
      'Process the following CSV row.',
      '',
      '{{selected_labelled}}',
      '',
      'Return only the final answer for the response column.',
    ].join('\n'),
  },
  {
    id: 'joined-inline',
    label: 'Single-line concatenation',
    description: 'Selected column values joined on a single line.',
    template: [
      'Process this row:',
      '{{selected_joined}}',
      '',
      'Return only the final answer.',
    ].join('\n'),
  },
  {
    id: 'json-object',
    label: 'Compact JSON object',
    description: 'Selected columns rendered as JSON.',
    template: [
      'Process this JSON row object:',
      '{{selected_json}}',
      '',
      'Return only the final answer.',
    ].join('\n'),
  },
  {
    id: 'instruction-heavy',
    label: 'Instruction + row details',
    description: 'Longer prompt suitable for more complex extraction.',
    template: [
      'You are processing one row from a CSV file.',
      'Use only the row values below.',
      'Do not invent missing facts.',
      '',
      '{{selected_labelled}}',
      '',
      'Return a single response suitable for storage in a CSV column called response.',
    ].join('\n'),
  },
];
