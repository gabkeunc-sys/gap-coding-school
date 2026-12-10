export const imageTypes = {'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};

export function showImage(db, container, picture, bucket='lecture-images', fallback='강의노트 첨부 이미지') {
  if (!picture?.path) return;
  const img = document.createElement('img');
  img.alt = picture.alt || fallback;
  img.className = 'lecture-picture';
  img.loading = 'lazy';
  container.append(img);
  db.storage.from(bucket).createSignedUrl(picture.path, 86400).then(({data,error}) => {
    if (!error && data) img.src = data.signedUrl;
    else img.replaceWith(document.createTextNode('이미지를 불러오지 못했습니다.'));
  });
}
