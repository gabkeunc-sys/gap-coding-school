export async function loadChapters(db) {
  const url = new URL('./assets/chapter-rag.json?v=concepts1', import.meta.url);
  const [response, {data, error}] = await Promise.all([
    fetch(url), db.from('lecture_chapters').select('id,content,revision').order('created_at').order('id')
  ]);
  if (error) throw error;
  if (!response.ok) throw Error('기본 강의노트를 불러오지 못했습니다.');
  const chapters = new Map((await response.json()).map(ch => [ch.id, {...ch, revision:0}]));
  for (const row of data) chapters.set(row.id, {...row.content, id:row.id, revision:row.revision});
  return [...chapters.values()];
}
