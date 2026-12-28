// Apply the saved palette before stylesheets paint the workspace.
try {
 document.documentElement.dataset.theme = localStorage.getItem('madds-pr-theme') === 'dark' ? 'dark' : 'light';
} catch {
 document.documentElement.dataset.theme = 'light';
}
