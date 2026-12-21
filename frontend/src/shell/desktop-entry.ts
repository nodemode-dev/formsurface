export interface DesktopEntry { outcome: string; appimage: boolean; enabled: boolean; path: string }

export const inTauri = (): boolean => '__TAURI_INTERNALS__' in window;

export async function desktopEntry(): Promise<DesktopEntry | null> {
  if (!inTauri()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<DesktopEntry>('desktop_entry_status');
  } catch {
    return null;
  }
}

export async function setDesktopEntry(on: boolean): Promise<DesktopEntry> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<DesktopEntry>('desktop_entry_set', { on });
}
