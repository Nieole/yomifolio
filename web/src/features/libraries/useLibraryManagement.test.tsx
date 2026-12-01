// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { fetchStub, hang, jsonResponse, networkError, type FetchStub } from '../../test/fetchStub';
import { useLibraryManagement } from './useLibraryManagement';

const { toast, invalidate } = vi.hoisted(() => ({toast:vi.fn(),invalidate:vi.fn()}));
vi.mock('../../components/ToastProvider',()=>({useToast:()=>({showToast:toast})}));
vi.mock('../../i18n/LocaleProvider',()=>({useI18n:()=>({t:(key:string)=>key})}));
vi.mock('../../session/ApplicationSessionProvider',async(importOriginal)=>({...await importOriginal<typeof import('../../session/ApplicationSessionProvider')>(),useLibraryInvalidation:()=>invalidate,useLibraryRefresh:()=>0}));

const EXISTING = {id:1,name:'Existing',path:'/original',scan_mode:'none',scan_formats:'cbz'};
const submit = {preventDefault(){}} as React.FormEvent;
let stub: FetchStub;
beforeEach(()=>{ vi.clearAllMocks(); stub = fetchStub().on('GET','/api/libraries',[]); });

async function editExisting(onRelocation = vi.fn()) {
 stub.on('GET','/api/libraries',[EXISTING]);
 const view=renderHook(()=>useLibraryManagement(false,onRelocation));
 await waitFor(()=>expect(view.result.current.libraries).toHaveLength(1));
 act(()=>{ view.result.current.openEditLibraryModal(1); });
 act(()=>{ view.result.current.editForm.setPath('/changed'); });
 return view;
}

it('keeps drafts and browser location after rejected save, then distinguishes committed save from failed navigation refresh',async()=>{
 const {result}=renderHook(()=>useLibraryManagement(false,vi.fn()));
 await waitFor(()=>expect(result.current.loading).toBe(false));
 act(()=>{result.current.setShowAddModal(true); result.current.addForm.bindings.onNameChange('New'); result.current.addForm.setPath('/books');});
 stub.on('GET','/api/browse-dirs',{current:'/chosen',parent:'/',dirs:[],drives:[]});
 act(()=>result.current.openDirectoryBrowser());
 await waitFor(()=>expect(result.current.browseCurrent).toBe('/chosen'));
 stub.on('POST','/api/libraries',networkError());
 await act(()=>result.current.handleAddLibrary(submit));
 expect(result.current.showAddModal).toBe(true); expect(result.current.addForm.values.path).toBe('/books');
 expect(result.current.browseCurrent).toBe('/chosen');
 expect(toast).toHaveBeenLastCalledWith('layout.toast.addLibraryFailed','error');
 expect(stub.requests('POST','/api/libraries')[0].body).toMatchObject({name:'New',path:'/books'});
 stub.on('POST','/api/libraries',{saved:true,id:4,initial_scan:{admitted:false},warnings:['initial_scan_not_admitted']});
 stub.on('GET','/api/libraries',jsonResponse({error:'refresh failed'},{status:500}));
 await act(()=>result.current.handleAddLibrary(submit));
 expect(result.current.showAddModal).toBe(false); expect(result.current.addForm.values.path).toBe('');
 expect(invalidate).toHaveBeenCalled(); expect(toast).toHaveBeenLastCalledWith('librarySave.refreshFailed','error');
});

it('navigates the directory browser by path',async()=>{
 const {result}=renderHook(()=>useLibraryManagement(false,vi.fn()));
 await waitFor(()=>expect(result.current.loading).toBe(false));
 stub.on('GET','/api/browse-dirs',req=>({current:req.query.get('path') ?? '/',parent:'/',dirs:[{name:'a b',path:'/media/a b'}],drives:[]}));
 act(()=>result.current.navigateDirectoryBrowser('/media/a b'));
 await waitFor(()=>expect(result.current.browseCurrent).toBe('/media/a b'));
 expect(result.current.browseDirs).toEqual([{name:'a b',path:'/media/a b'}]);
 // 打开时不带 path；按路径翻时空路径也照常写出 path=。
 act(()=>result.current.openDirectoryBrowser());
 act(()=>result.current.navigateDirectoryBrowser(''));
 await waitFor(()=>expect(stub.requests('GET','/api/browse-dirs')).toHaveLength(3));
 expect(stub.requests('GET','/api/browse-dirs').map(req=>req.query.get('path'))).toEqual(['/media/a b',null,'']);
});

it('explains each validation issue the server reports for a new library',async()=>{
 const {result}=renderHook(()=>useLibraryManagement(false,vi.fn()));
 await waitFor(()=>expect(result.current.loading).toBe(false));
 stub.on('POST','/api/libraries',jsonResponse({error:'invalid',validation:{issues:[{field:'path',message:'not a directory'},{field:'name',message:'required'}]}},{status:422}));
 await act(()=>result.current.handleAddLibrary(submit));
 expect(toast).toHaveBeenLastCalledWith('path: not a directory\nname: required','error');
});

it('fills default scan formats from server capabilities for an administrator',async()=>{
 stub.on('GET','/api/system/capabilities',{default_scan_formats:'cbz,epub'});
 const {result}=renderHook(()=>useLibraryManagement(true,vi.fn()));
 await waitFor(()=>expect(result.current.supportedScanFormats).toBe('cbz,epub'));
 expect(result.current.addForm.values.scanFormats).toBe('cbz,epub');
});

it('aborts the capability read and the directory listing still in flight when it unmounts',async()=>{
 stub.on('GET','/api/system/capabilities',hang()).on('GET','/api/browse-dirs',hang());
 const {result,unmount}=renderHook(()=>useLibraryManagement(true,vi.fn()));
 await waitFor(()=>expect(stub.requests('GET','/api/system/capabilities')).toHaveLength(1));
 act(()=>result.current.openDirectoryBrowser());
 unmount();
 expect(stub.requests('GET','/api/system/capabilities')[0].signal?.aborted).toBe(true);
 expect(stub.requests('GET','/api/browse-dirs')[0].signal?.aborted).toBe(true);
});

it('shows only the latest directory when an earlier listing answers late',async()=>{
 const {result}=renderHook(()=>useLibraryManagement(false,vi.fn()));
 await waitFor(()=>expect(result.current.loading).toBe(false));
 const slow=Promise.withResolvers<unknown>();
 stub.on('GET','/api/browse-dirs',req=>req.query.get('path')==='/slow'?slow.promise:{current:req.query.get('path'),parent:'/',dirs:[],drives:[]});
 act(()=>result.current.navigateDirectoryBrowser('/slow'));
 act(()=>result.current.navigateDirectoryBrowser('/fast'));
 await waitFor(()=>expect(result.current.browseCurrent).toBe('/fast'));
 const [late]=stub.requests('GET','/api/browse-dirs');
 expect(late.signal?.aborted).toBe(true);
 slow.resolve({current:'/slow',parent:'/',dirs:[],drives:[]});
 await act(async()=>{ await new Promise(resolve=>setTimeout(resolve,0)); });
 expect(result.current.browseCurrent).toBe('/fast');
});

it('keeps the edit draft and explains temporary occupancy from its API code',async()=>{
 const {result}=await editExisting();
 stub.on('PUT','/api/libraries/1',jsonResponse({code:'library_unavailable',conflicts:[{reason:'wait_for_reads'}]},{status:409}));
 await act(()=>result.current.handleEditLibrarySubmit(submit));
 expect(result.current.showEditModal).toBe(true); expect(result.current.editForm.values.path).toBe('/changed');
 expect(toast).toHaveBeenLastCalledWith('librarySave.unavailable','error');
 expect(stub.requests('PUT','/api/libraries/1')[0].body).toMatchObject({name:'Existing',path:'/changed'});
});

it('hands a path change that needs relocation over to the relocation flow',async()=>{
 const onRelocation=vi.fn();
 const {result}=await editExisting(onRelocation);
 stub.on('PUT','/api/libraries/1',jsonResponse({error:'relocation required',code:'relocation_required'},{status:409}));
 await act(()=>result.current.handleEditLibrarySubmit(submit));
 expect(result.current.showEditModal).toBe(false);
 expect(onRelocation).toHaveBeenCalledWith('1','/changed');
 expect(toast).toHaveBeenLastCalledWith('relocation.editRedirect');
});

it('explains a protected library path and keeps the edit draft',async()=>{
 const onRelocation=vi.fn();
 const {result}=await editExisting(onRelocation);
 stub.on('PUT','/api/libraries/1',jsonResponse({error:'protected',code:'relocation_protected'},{status:409}));
 await act(()=>result.current.handleEditLibrarySubmit(submit));
 expect(result.current.showEditModal).toBe(true); expect(result.current.editForm.values.path).toBe('/changed');
 expect(onRelocation).not.toHaveBeenCalled();
 expect(toast).toHaveBeenLastCalledWith('relocation.protection.explanation','error');
});
