import { PulseNoteAPI } from '../shared/ipc';

declare global {
  interface Window {
    pulseNote: PulseNoteAPI;
  }
}

export {};
