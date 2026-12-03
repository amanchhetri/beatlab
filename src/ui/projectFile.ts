import { useStore } from '../store/singleton';
import { downloadProjectFile } from '../lib/projectIO';

export function timestampedFilename(ext: string): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `beatlab-${stamp}.${ext}`;
}

/** The project on screen, in the shape the file and share-link formats use. */
export function snapshotProject() {
  const s = useStore.getState();
  return {
    schemaVersion: 1 as const,
    channels: s.channels,
    patterns: s.patterns,
    patternOrder: s.patternOrder,
    playlist: s.playlist,
    bpm: s.bpm,
    mixer: s.mixer,
  };
}

/** Download the project on screen as a .beatlab file. */
export function saveProjectFile(): void {
  downloadProjectFile(snapshotProject(), timestampedFilename('beatlab'));
}
