export type ToPython =
  | { type: 'boot'; id: number; indexURL: string }
  | { type: 'run'; id: number; code: string }
  | { type: 'click'; id: number; label: string }
  | { type: 'event'; name: string; payload: string }
  | { type: 'reply'; id: number; ok: true; value: string }
  | { type: 'reply'; id: number; ok: false; error: string };

export type FromPython =
  | { type: 'call'; id: number; command: string; args: string }
  | { type: 'log'; line: string; error: boolean }
  | { type: 'buttons'; labels: string[] }
  | { type: 'done'; id: number; ok: true; value: string }
  | { type: 'done'; id: number; ok: false; error: string };
