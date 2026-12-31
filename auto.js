'use strict';
// Used by the Windows script and the Mac script: the address gives the code and the run, for example #code=CMDX4444&kind=allow
const wish = new URLSearchParams(location.hash.slice(1));
if (wish.get('code')) {
  const kindNow = wish.get('kind') || 'allow';
  $('code').value = wish.get('code'); $('kind').value = kindNow;
  const watcher = new MutationObserver(() => {
    if (!$('say').textContent.startsWith('Finished')) return;
    watcher.disconnect();
    // After "again", do the upgrade page too, with no click.
    if (kindNow === 'again') { location.href = 'auto-upgrade.html#code=' + encodeURIComponent(wish.get('code')) + '&kind=allow'; return; }
    document.body.classList.add('done');
    $('say').textContent += ' Now go back to the window of the script.';
  });
  watcher.observe($('say'), { childList: true });
  start();
}
