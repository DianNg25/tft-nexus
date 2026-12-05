import snapshot from '../desktop/release-data/TFT-Nexus-Set19-19.1.json' with { type: 'json' };
import { parseRoster } from './roster.js';

export { snapshot as set19Snapshot };
export const set19Roster = parseRoster(snapshot);
