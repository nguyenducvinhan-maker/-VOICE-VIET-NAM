import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentFile } from './documentParser';

test('parseDocumentFile handles text file successfully', async () => {
  const file = new File(['Xin chào Việt Nam đây là tài liệu thử nghiệm.'], 'tai-lieu.txt', {
    type: 'text/plain',
  });
  const res = await parseDocumentFile(file);
  assert.equal(res.title, 'tai-lieu');
  assert.equal(res.content, 'Xin chào Việt Nam đây là tài liệu thử nghiệm.');
});
