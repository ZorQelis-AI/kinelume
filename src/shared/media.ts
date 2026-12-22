// One way to name a file of the project, however it was written: "audio/hit.wav", "./audio/hit.wav", asset('audio/hit.wav')
// or `import hit from './audio/hit.wav'`.

/** The address the pages load it from. */
export function mediaUrl(src: string): string {
  if (/^(data|blob):/.test(src) || src.startsWith('/project/') || src.startsWith('/build/')) return src;
  const { path } = mediaFile(src);
  return `/project/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/** Where it is on disk: in the project, or in the folder where bundled imports are kept. */
export function mediaFile(src: string): { root: 'project' | 'build'; path: string } {
  if (/^https?:/i.test(src)) throw new Error(`"${src}" is on the internet, and a render must not depend on it. Download the file, then put it in the project: kinelume add <file>.`);
  const clean = src.replace(/\\/g, '/').replace(/[?#].*$/, ''), mount = /^\/(project|build)\//.exec(clean);
  const path = mount ? clean.slice(mount[0].length).split('/').map(decodeURIComponent).join('/') : clean.replace(/^(\.?\/)+/, '');
  if (/^[a-z]:\//i.test(clean) || path.split('/').includes('..')) throw new Error(`"${src}" is outside the project folder. Copy it in first: kinelume add <file>.`);
  return { root: mount?.[1] === 'build' ? 'build' : 'project', path };
}
