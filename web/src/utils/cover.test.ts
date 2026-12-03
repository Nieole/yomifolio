import { describe, expect, it } from 'vitest';
import { HttpError } from '../api/http';
import { fetchStub, jsonResponse, STUB_CSRF_TOKEN, STUB_LOCALE } from '../test/fetchStub';
import { setBookCoverFromPage, uploadBookCover } from './cover';

describe('setBookCoverFromPage', () => {
  it('POSTs the page number to the cover endpoint and returns the new path', async () => {
    const stub = fetchStub().on('POST', '/api/books/42/cover', { cover_path: '/covers/42.jpg' });

    const result = await setBookCoverFromPage(42, 3);

    expect(result).toBe('/covers/42.jpg');
    const [req] = stub.requests('POST', '/api/books/42/cover');
    expect(req.headers.get('Content-Type')).toBe('application/json');
    expect(req.body).toEqual({ page: 3 });
  });

  it('rejects with the server error when the backend refuses the page', async () => {
    fetchStub().on('POST', '/api/books/7/cover', jsonResponse({ code: 'invalid_body', error: '页码越界' }, { status: 400 }));

    const err = await setBookCoverFromPage(7, 99).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(400);
    expect((err as HttpError).body).toEqual({ code: 'invalid_body', error: '页码越界' });
  });
});

describe('uploadBookCover', () => {
  it('POSTs the file as FormData without a hand-set Content-Type and returns the new path', async () => {
    const stub = fetchStub().on('POST', '/api/books/9/cover/upload', { cover_path: '/covers/up.jpg' });
    const file = new File(['binarydata'], 'my cover.png', { type: 'image/png' });

    const result = await uploadBookCover(9, file);

    expect(result).toBe('/covers/up.jpg');
    const [req] = stub.requests('POST', '/api/books/9/cover/upload');
    // 手设 multipart 会丢掉 boundary，类型要留给 fetch 按 FormData 自己生成。
    expect(req.headers.has('Content-Type')).toBe(false);
    expect(req.body).toBeInstanceOf(FormData);
    const uploaded = (req.body as FormData).get('file');
    expect(uploaded).toBeInstanceOf(File);
    expect((uploaded as File).name).toBe('my cover.png');
  });

  // 上传不走 sendJSON，CSRF 与语言头靠它自己写出：缺了 CSRF 头后端答 403，缺了语言头拒绝说明不是界面语言。
  it('sends the CSRF and locale headers itself', async () => {
    const stub = fetchStub().on('POST', '/api/books/9/cover/upload', { cover_path: '/covers/up.jpg' });

    await uploadBookCover(9, new File(['binarydata'], 'cover.png', { type: 'image/png' }));

    const [req] = stub.requests('POST', '/api/books/9/cover/upload');
    expect(req.headers.get('X-CSRF-Token')).toBe(STUB_CSRF_TOKEN);
    expect(req.headers.get('X-App-Locale')).toBe(STUB_LOCALE);
  });
});
