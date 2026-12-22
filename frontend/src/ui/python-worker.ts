import { loadPyodide } from 'pyodide';
import serverPy from '../../../mcp/server.py?raw';
import { VERSION } from '../version';
import projectPy from '../../../mcp/formsurface_api/project.py?raw';
import textureSetPy from '../../../mcp/formsurface_api/textureset.py?raw';
import layerStackPy from '../../../mcp/formsurface_api/layerstack.py?raw';
import bakingPy from '../../../mcp/formsurface_api/baking.py?raw';
import exportPy from '../../../mcp/formsurface_api/export.py?raw';
import resourcePy from '../../../mcp/formsurface_api/resource.py?raw';
import displayPy from '../../../mcp/formsurface_api/display.py?raw';
import initPy from '../python/api_init.py?raw';
import eventPy from '../python/event.py?raw';
import uiPy from '../python/ui.py?raw';
import httpxPy from '../python/httpx.py?raw';
import pydanticPy from '../python/pydantic.py?raw';
import mcpServerPy from '../python/mcpserver.py?raw';
import type { FromPython, ToPython } from './python-messages';

type PyCallable = ((...args: unknown[]) => unknown) & { callPromising?: (...args: unknown[]) => Promise<unknown> };

interface Pyodide {
  FS: { mkdirTree(path: string): void; writeFile(path: string, data: string): void };
  runPythonAsync(code: string): Promise<unknown>;
  setStdout(options: { batched: (line: string) => void }): void;
  setStderr(options: { batched: (line: string) => void }): void;
}

const FILES: [string, string][] = [
  ['server.py', serverPy], ['../VERSION', VERSION], ['httpx.py', httpxPy], ['pydantic.py', pydanticPy],
  ['mcp/__init__.py', ''], ['mcp/types.py', 'class ToolAnnotations:\n    def __init__(self, **hints):\n        self.__dict__.update(hints)\n'], ['mcp/server/__init__.py', ''], ['mcp/server/mcpserver/__init__.py', 'from ._impl import Image, MCPServer\n'],
  ['mcp/server/mcpserver/_impl.py', mcpServerPy], ['mcp/server/mcpserver/exceptions.py', 'from ._impl import ToolError\n'],
  ['formsurface_api/__init__.py', initPy], ['formsurface_api/project.py', projectPy], ['formsurface_api/textureset.py', textureSetPy],
  ['formsurface_api/layerstack.py', layerStackPy], ['formsurface_api/baking.py', bakingPy], ['formsurface_api/export.py', exportPy],
  ['formsurface_api/resource.py', resourcePy], ['formsurface_api/display.py', displayPy], ['formsurface_api/event.py', eventPy], ['formsurface_api/ui.py', uiPy],
];

const ROOT = '/home/pyodide/formsurface';
const scope = self as unknown as { postMessage(message: FromPython): void; onmessage: ((event: MessageEvent<ToPython>) => void) | null } & Record<string, unknown>;
const listeners = new Map<string, Set<PyCallable>>();
const buttons = new Map<string, PyCallable>();
const waiting = new Map<number, { resolve: (text: string) => void; reject: (error: Error) => void }>();
let nextCall = 0;
let loading: Promise<Pyodide> | undefined;

const post = (message: FromPython): void => scope.postMessage(message);
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

function call(fn: PyCallable, ...args: unknown[]): Promise<unknown> {
  return Promise.resolve(fn.callPromising ? fn.callPromising(...args) : fn(...args));
}

scope.formsurfaceAgent = (command: string, args: string): Promise<string> => new Promise((resolve, reject) => {
  const id = ++nextCall;
  waiting.set(id, { resolve, reject });
  post({ type: 'call', id, command: String(command), args: String(args) });
});
scope.formsurfaceOn = (name: string, fn: PyCallable) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name)!.add(fn); };
scope.formsurfaceOff = (name: string, fn: PyCallable) => { listeners.get(name)?.delete(fn); };
scope.formsurfaceLog = (line: string) => post({ type: 'log', line: String(line), error: false });
scope.formsurfaceButton = (label: string, fn: PyCallable | null) => {
  if (fn) buttons.set(label, fn); else buttons.delete(label);
  post({ type: 'buttons', labels: [...buttons.keys()] });
};

async function boot(indexURL: string): Promise<Pyodide> {
  const py = await loadPyodide({ indexURL }) as unknown as Pyodide;
  py.setStdout({ batched: (line) => post({ type: 'log', line, error: false }) });
  py.setStderr({ batched: (line) => post({ type: 'log', line, error: true }) });
  for (const dir of ['mcp/server/mcpserver', 'formsurface_api']) py.FS.mkdirTree(`${ROOT}/${dir}`);
  for (const [path, text] of FILES) py.FS.writeFile(`${ROOT}/${path}`, text);
  await py.runPythonAsync(`import sys\nsys.path.insert(0, ${JSON.stringify(ROOT)})\nimport formsurface_api`);
  return py;
}

async function finish(id: number, work: () => Promise<unknown>): Promise<void> {
  try {
    const result = await work();
    post({ type: 'done', id, ok: true, value: result === undefined || result === null ? '' : String(result) });
  } catch (error) {
    post({ type: 'done', id, ok: false, error: message(error) });
  }
}

function emit(name: string, payload: string): void {
  for (const fn of listeners.get(name) ?? []) call(fn, payload).catch((error) => post({ type: 'log', line: `${name} handler: ${message(error)}`, error: true }));
}

scope.onmessage = (event) => {
  const data = event.data;
  if (data.type === 'reply') {
    const pending = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.ok) pending?.resolve(data.value); else pending?.reject(new Error(data.error));
  } else if (data.type === 'boot') {
    loading ??= boot(data.indexURL);
    finish(data.id, async () => { await loading; return ''; });
  } else if (data.type === 'run') {
    finish(data.id, async () => (await loading!).runPythonAsync(data.code));
  } else if (data.type === 'click') {
    const fn = buttons.get(data.label);
    finish(data.id, async () => { if (!fn) throw new Error(`No plugin button ${data.label}`); await call(fn); return ''; });
  } else if (data.type === 'event') {
    emit(data.name, data.payload);
  }
};
