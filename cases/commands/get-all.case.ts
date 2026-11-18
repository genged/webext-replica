import { defineCase } from '../../harness/case.js';

/** commands.getAll with the recorder's manifest commands (onCommand needs a key press). */
export default defineCase('commands/get-all', async (chrome) => {
  await chrome.commands.getAll();
});
