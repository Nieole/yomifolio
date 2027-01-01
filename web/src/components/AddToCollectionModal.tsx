import { useState, useEffect } from 'react';
import type { AddSeriesToCollectionRequest, CollectionMembersAdded, CollectionSelectionRequest, CollectionSelectionResult, CollectionSummary } from '../api/generated';
import { getApiErrorMessage, sendJSON } from '../api/http';
import { FolderHeart, Loader2 } from 'lucide-react';
import { useLatestRequest } from '../hooks/useLatestRequest';
import { ModalShell } from './ui/ModalShell';
import { modalPrimaryButtonClass, modalSectionClass } from './ui/modalStyles';
import { useI18n } from '../i18n/LocaleProvider';
import { useToast } from './ToastProvider';
import { COLLECTIONS_CHANGED } from '../session/refreshHits';

interface Props {
    seriesIds: number[];
    onClose: () => void;
    scope?: string;
    /** 加入成功后调用；合集的失效由弹窗自己声明，调用方只管提示与收尾。 */
    onSuccess: (result: CollectionSelectionResult) => void;
}

export default function AddToCollectionModal({ seriesIds, scope, onClose, onSuccess }: Props) {
    const { t } = useI18n();
    const { showToast } = useToast();
    const [collections, setCollections] = useState<CollectionSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [addingTo, setAddingTo] = useState<number | null>(null);
    // 合集列表随弹窗挂载读取；弹窗关掉之后迟到的读与加入都不落地，已提交的加入照样失效合集。
    const list = useLatestRequest();

    useEffect(() => {
        void list.run(signal => sendJSON<CollectionSummary[]>('GET', '/api/collections/', { signal }), {
            onSuccess: setCollections,
            onError: err => console.error(err),
            onSettled: () => setLoading(false),
        });
    }, [list]);

    const handleAddToCollection = (collectionId: number) => {
        setAddingTo(collectionId);
        const url = `/api/collections/${collectionId}`;
        void list.write(async signal => {
            if (scope !== undefined) {
                return sendJSON<CollectionSelectionResult>('POST', `${url}/selection`, {
                    query: { libraryId: scope },
                    body: { series_ids: seriesIds } satisfies CollectionSelectionRequest,
                    signal,
                });
            }
            const { added } = await sendJSON<CollectionMembersAdded>('POST', `${url}/series`, {
                body: { series_ids: seriesIds } satisfies AddSeriesToCollectionRequest,
                signal,
            });
            return { added, existing: new Set(seriesIds).size - added, unavailable: 0 };
        }, {
            invalidates: COLLECTIONS_CHANGED,
            onSuccess: result => {
                onSuccess(result);
                onClose();
            },
            onError: err => showToast(getApiErrorMessage(err, t('addToCollection.failed')), 'error'),
            onSettled: () => setAddingTo(null),
        });
    };

    return (
        <ModalShell
            open
            onClose={onClose}
            title={t('addToCollection.title')}
            description={t('addToCollection.description', { count: seriesIds.length })}
            icon={<FolderHeart className="h-5 w-5" />}
            size="compact"
        >
            <div className="space-y-4">
                {loading ? (
                    <div className={`${modalSectionClass} flex justify-center py-10`}>
                        <Loader2 className="w-8 h-8 animate-spin text-komgaPrimary" />
                    </div>
                ) : collections.length === 0 ? (
                    <div className={`${modalSectionClass} text-center py-10 text-gray-400`}>
                        <p className="text-sm font-medium text-gray-200">{t('addToCollection.empty')}</p>
                        <p className="mt-2 text-xs text-gray-500">{t('addToCollection.emptyHint')}</p>
                    </div>
                ) : (
                    <div className={`${modalSectionClass} max-h-[58dvh] space-y-2 overflow-y-auto pr-1 custom-scrollbar`}>
                        {collections.map(c => (
                            <button
                                key={c.id}
                                disabled={addingTo !== null}
                                onClick={() => handleAddToCollection(c.id)}
                                className="group flex w-full items-center justify-between rounded-2xl border border-gray-800 bg-gray-900/60 px-4 py-3.5 text-left transition-all hover:border-gray-700 hover:bg-gray-800/80 disabled:opacity-50"
                            >
                                <div>
                                    <h4 className="font-medium text-gray-100 transition-colors group-hover:text-white">{c.name}</h4>
                                    <p className="mt-1 text-xs text-gray-500">{t('common.seriesCount', { count: c.series_count })}</p>
                                </div>
                                {addingTo === c.id ? (
                                    <Loader2 className="w-4 h-4 animate-spin text-komgaPrimary" />
                                ) : (
                                    <div className={`${modalPrimaryButtonClass} px-3 py-2 text-xs opacity-0 transition-opacity group-hover:opacity-100`}>
                                        {t('addToCollection.add')}
                                    </div>
                                )}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </ModalShell>
    );
}
