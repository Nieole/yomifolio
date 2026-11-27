/**
 * 守「挑中即识别」与服务端的约定：挑中的结果原样交给该来源的识别结论，记不下时让弹窗报失败；
 * 读不到系列的识别时弹窗照常可用，不因为提示用的那份数据失败而整个打不开。
 */

import { describe, expect, it } from 'vitest';
import { HttpError } from '../../api/http';
import { fetchStub, jsonResponse, networkError } from '../../test/fetchStub';
import { identifyAsOwner, loadIdentification } from './ownerPick';

const IDENTIFICATION = { series_id: 2, status: 'identified', conclusions: [], excluded_candidates: [] };

describe('loadIdentification', () => {
  it('reads the series identification', async () => {
    fetchStub().on('GET', '/api/identification/series/2', IDENTIFICATION);
    expect(await loadIdentification(2)).toEqual(IDENTIFICATION);
  });

  it.each([
    ['the server refuses', jsonResponse({ error: 'gone' }, { status: 404 })],
    ['the network is down', networkError()],
  ])('gives null when %s', async (_name, reply) => {
    fetchStub().on('GET', '/api/identification/series/2', reply);
    expect(await loadIdentification(2)).toBeNull();
  });
});

describe('identifyAsOwner', () => {
  it('puts the picked result under its source and returns the authoritative outcome', async () => {
    const outcome = { identification: IDENTIFICATION, operation_id: 'op-1' };
    const stub = fetchStub().on('PUT', '/api/identification/series/2/conclusions/bangumi', outcome);
    const picked = { SourceID: 42, Title: '孤独摇滚' };

    expect(await identifyAsOwner(2, 'bangumi', picked)).toEqual(outcome);
    expect(stub.requests('PUT', '/api/identification/series/2/conclusions/bangumi').map((req) => req.body)).toEqual([{ result: picked }]);
  });

  it('fails with the server refusal so the dialog can report it', async () => {
    fetchStub().on('PUT', '/api/identification/series/2/conclusions/bangumi', jsonResponse({ error: 'stale' }, { status: 409 }));
    await expect(identifyAsOwner(2, 'bangumi', {})).rejects.toBeInstanceOf(HttpError);
  });
});
