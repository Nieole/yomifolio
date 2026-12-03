// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { SeriesBookCard } from '../pages/series-detail/SeriesBookCard';
import { SeriesVolumeGrid } from '../pages/series-detail/SeriesVolumeGrid';
import { seriesVolumes } from '../features/series-workspace/volumes';
import { bookView, volumeSummary } from '../test/fixtures';

vi.mock('../i18n/LocaleProvider',()=>({useI18n:()=>({t:(key:string)=>key})}));
vi.mock('../auth/AuthProvider',()=>({useAuth:()=>({isAdmin:false})}));
vi.mock('../components/ToastProvider',()=>({useToast:()=>({showToast:vi.fn()})}));
afterEach(cleanup);

it('shows an unknown-page completion as mark-unread without inventing volume pages',()=>{
 const book=bookView(1,{name:'Unknown',volume:'Volume 1',page_count:0,is_read:true});
 const toggle=vi.fn();
 render(<MemoryRouter><SeriesBookCard book={book} isSelectionMode={false} isSelected={false} onCardClick={vi.fn()} onQuickToggleRead={toggle} onExportComicInfo={vi.fn()} onWriteComicInfo={vi.fn()} onCopyPath={vi.fn()} /></MemoryRouter>);
 fireEvent.click(screen.getByTitle('series.book.markUnread'));
 expect(toggle).toHaveBeenCalledWith(book,false);
 expect(document.body.textContent).not.toContain('99999');
 cleanup();
 const {volumes}=seriesVolumes([book],[volumeSummary('Volume 1',[book])]);
 render(<SeriesVolumeGrid volumes={volumes} isSelectionMode={false} selectedVolumes={[]} onToggleVolumeSelection={vi.fn()} onCardClick={vi.fn()} onQuickToggleVolumeRead={vi.fn()} />);
 expect(screen.getByTitle('series.content.markVolumeUnread')).toBeTruthy();
});
