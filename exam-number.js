export function questionNumber(heading, number) {
  const badge = document.createElement('span');
  badge.className = 'exam-number';
  const prefix = document.createElement('span');
  prefix.className = 'exam-number-prefix';
  prefix.textContent = '문항 ';
  badge.append(prefix, String(number));
  heading.prepend(badge, ' ');
}

export const choiceNumbers = ['①', '②', '③', '④'];
