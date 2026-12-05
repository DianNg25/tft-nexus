import { suggestTeams } from './planner.js';

self.addEventListener('message', ({ data }) => {
  try {
    self.postMessage({ teams: suggestTeams(data.roster, data.match) });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
});
