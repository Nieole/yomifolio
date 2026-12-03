// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { HttpError } from '../api/http';
import { fetchStub, jsonResponse, networkError } from '../test/fetchStub';
import { readMarkResult } from '../test/fixtures';
import { refusal } from '../test/libraryFixtures';
import { useLatestRequest } from '../hooks/useLatestRequest';
import { useReadStateMutation } from './useReadStateMutation';

// stubMarks 让第一次请求按 failure 应答，之后的请求都写进了 7 号书；返回函数列出已发出的请求体。
function stubMarks(path: string, failure: () => unknown) {
  let calls = 0;
  const stub = fetchStub().on('POST', path, () => (calls++ === 0 ? failure() : readMarkResult([7])));
  return () => stub.requests('POST', path).map((req) => req.body);
}

it('keeps the same operation and occurrence when a failed mark is retried',async()=>{
 const bodies=stubMarks('/api/books/bulk-progress',networkError());
 const {result}=renderHook(()=>useReadStateMutation(useLatestRequest()));
 await act(async()=>{await expect(result.current.markBooks([7],false)).resolves.toMatchObject({status:'failed',error:expect.any(TypeError)})});
 await act(async()=>{await result.current.markBooks([7],false)});
 expect(bodies()[0]).toEqual(bodies()[1]);
 expect(bodies()[1]).toMatchObject({book_ids:[7],is_read:false,operation_id:expect.any(String),occurred_at:expect.any(String)});
 await act(async()=>{await result.current.markBooks([7],false)});
 expect(bodies()[2]).not.toEqual(bodies()[1]);
});

it('treats an opposite read-state choice as a new operation',async()=>{
 const bodies=stubMarks('/api/series/bulk-progress',networkError());
 const {result}=renderHook(()=>useReadStateMutation(useLatestRequest()));
 await act(async()=>{await expect(result.current.markSeries([4],false)).resolves.toMatchObject({status:'failed',error:expect.any(TypeError)})});
 await act(async()=>{await result.current.markSeries([4],true)});
 await act(async()=>{await result.current.markSeries([4],false)});
 expect(bodies()[2]).not.toEqual(bodies()[0]);
 expect(bodies()[2]).toMatchObject({series_ids:[4],is_read:false});
});

it('reads a partial commit from the read_marks_incomplete refusal and replays the same fact on retry',async()=>{
 const bodies=stubMarks('/api/books/bulk-progress',()=>jsonResponse(refusal('read_marks_incomplete','标记阅读状态没有全部完成',{committed_book_ids:[7]}),{status:500}));
 const {result}=renderHook(()=>useReadStateMutation(useLatestRequest()));
 let outcome:unknown;
 await act(async()=>{outcome=await result.current.markBooks([7,8],true)});
 expect(outcome).toEqual({status:'done',value:{committed:true,incomplete:true,warnings:false}});
 await act(async()=>{outcome=await result.current.markBooks([7,8],true)});
 expect(outcome).toEqual({status:'done',value:{committed:true,incomplete:false,warnings:false}});
 expect(bodies()[1]).toEqual(bodies()[0]);
});

it('reports activity warnings beside a complete mark',async()=>{
 fetchStub().on('POST','/api/books/bulk-progress',readMarkResult([7],{warnings:1}));
 const {result}=renderHook(()=>useReadStateMutation(useLatestRequest()));
 await act(async()=>{await expect(result.current.markBooks([7],true)).resolves.toEqual({status:'done',value:{committed:true,incomplete:false,warnings:true}})});
});

it('fails with the server error when the incomplete mark committed nothing',async()=>{
 stubMarks('/api/books/bulk-progress',()=>jsonResponse(refusal('read_marks_incomplete','标记阅读状态没有全部完成',{committed_book_ids:[]}),{status:500}));
 const {result}=renderHook(()=>useReadStateMutation(useLatestRequest()));
 let failure:unknown;
 await act(async()=>{const marked=await result.current.markBooks([7],true);failure=marked.status==='failed'?marked.error:marked});
 expect(failure).toBeInstanceOf(HttpError);
 expect(failure).toMatchObject({status:500,body:{code:'read_marks_incomplete'}});
 await act(async()=>{await expect(result.current.markBooks([7],true)).resolves.toEqual({status:'done',value:{committed:true,incomplete:false,warnings:false}})});
});

it('reads committed books only off the read_marks_incomplete refusal',async()=>{
 stubMarks('/api/books/bulk-progress',()=>jsonResponse({code:'internal',committed_book_ids:[7]},{status:500}));
 const {result}=renderHook(()=>useReadStateMutation(useLatestRequest()));
 let failure:unknown;
 await act(async()=>{const marked=await result.current.markBooks([7],true);failure=marked.status==='failed'?marked.error:marked});
 expect(failure).toBeInstanceOf(HttpError);
 expect(failure).toMatchObject({status:500,body:{code:'internal'}});
});
