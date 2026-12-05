// Short suggested answers chosen by simple word matching. Nothing is sent anywhere to produce them.
export function quickReplies(last: { text?: string; voice: boolean }, role: 'student' | 'teacher'): string[] {
  const text = (last.text ?? '').toLowerCase();
  const student = role === 'student';
  if (last.voice) return student ? ['I have listened, thank you', 'Please explain again'] : ['Well done', 'Please repeat it', 'Good, keep practising'];
  if (/salam|السلام/.test(text)) return student ? ['Wa alaikum salam', 'Wa alaikum salam, teacher'] : ['Wa alaikum salam', 'Wa alaikum salam, how are you?'];
  if (/thank|jazak/.test(text)) return ['You are welcome', 'Wa iyyak'];
  if (/\b(hello|hi|good (morning|afternoon|evening))\b/.test(text)) return student ? ['Good day, teacher', 'Hello'] : ['Hello, how can I help?', 'Good day'];
  if (text.includes('?')) return student ? ['Yes', 'No, not yet', 'Please explain again'] : ['Yes', 'No', 'I will explain in class'];
  return student ? ['Okay, thank you', 'I understand', 'Please explain again'] : ['Okay', 'Well noted', 'I will get back to you'];
}
