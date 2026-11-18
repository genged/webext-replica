import { defineCase } from '../../harness/case.js';

/**
 * commands.onCommand when the user presses a command's shortcut (Ctrl+Shift+Y: "tidy"), and
 * action.onClicked when they press _execute_action's (Ctrl+Shift+U) and there is no popup.
 */
export default defineCase('commands/press', async (chrome, t) => {
  const win = await t.createWindow({ host: 'keys.test' });
  t.listen(chrome.commands.onCommand);
  t.listen(chrome.action.onClicked);
  await t.host({ op: 'keys', keys: 'Control+Shift+y' });
  await t.host({ op: 'keys', keys: 'Control+Shift+u' });
  void win;
}, { covers: ['commands.onCommand', 'action.onClicked'] });
