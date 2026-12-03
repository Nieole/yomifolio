import { useCallback, useEffect, useMemo, useState } from 'react';
import { getApiErrorMessage, localeHeaders, throwIfNotOk } from '../../api/http';
import type {
  AuthorView,
  BookView,
  MetadataProvenanceView,
  MetadataReviewView,
  RunSnapshot,
  SeriesContextResponse,
  SeriesContinue,
  SeriesLinkView,
  SeriesRelation,
  SeriesView,
  SeriesVolumeSummary,
  TagView,
} from '../../api/generated';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { seriesVolumes, type SeriesVolume } from './volumes';

interface UseSeriesContextParams {
  seriesId: string | undefined;
}

export interface SeriesContextState {
  loading: boolean;
  // error 为最近一次加载系列上下文失败的可读消息（成功后清空）；供详情页在主数据缺失时
  // 渲染错误 + 重试。
  error: string | null;
  retry: () => void;
  series: SeriesView | null;
  /** 系列的全部书，按服务端的书序。 */
  books: BookView[];
  /** 服务端的分卷与卷序，每卷带上它的书。 */
  volumes: SeriesVolume[];
  /** 不属于任何一卷的书，按服务端的书序。 */
  standaloneBooks: BookView[];
  tags: TagView[];
  authors: AuthorView[];
  links: SeriesLinkView[];
  // metadataVersion 是本次取到的元数据版本，用户按下保存时原样带回，服务端据此判断编辑
  // 期间有没有别的途径写过这个系列。系列未加载时为 null。
  metadataVersion: string | null;
  relations: SeriesRelation[];
  metadataReviews: MetadataReviewView[];
  metadataProvenance: MetadataProvenanceView[];
  failedTasks: RunSnapshot[];
  continueInfo: SeriesContinue | null;
  reload: (requireFresh?: boolean) => Promise<void>;
  setRelations: React.Dispatch<React.SetStateAction<SeriesRelation[]>>;
  setMetadataReviews: React.Dispatch<React.SetStateAction<MetadataReviewView[]>>;
  setMetadataProvenance: React.Dispatch<React.SetStateAction<MetadataProvenanceView[]>>;
  setFailedTasks: React.Dispatch<React.SetStateAction<RunSnapshot[]>>;
}

/**
 * useSeriesContext 读一个系列的上下文，系列页与阅读器共用。书序与分卷照服务端，不在前端重排；
 * 只认最新一次请求，本系列或全局的目录刷新到来时静默重取。一次挂载只对应一个系列：seriesId 只会从
 * 没有变成有（阅读器要等书信息落地才知道系列），换系列就是换页面实例（mm-adr-0021）。
 */
export function useSeriesContext({ seriesId }: UseSeriesContextParams): SeriesContextState {
  const [loading, setLoading] = useState(true);
  const [series, setSeries] = useState<SeriesView | null>(null);
  const [books, setBooks] = useState<BookView[]>([]);
  const [volumeSummaries, setVolumeSummaries] = useState<SeriesVolumeSummary[]>([]);
  const [tags, setTags] = useState<TagView[]>([]);
  const [authors, setAuthors] = useState<AuthorView[]>([]);
  const [links, setLinks] = useState<SeriesLinkView[]>([]);
  const [metadataVersion, setMetadataVersion] = useState<string | null>(null);
  const [relations, setRelations] = useState<SeriesRelation[]>([]);
  const [metadataReviews, setMetadataReviews] = useState<MetadataReviewView[]>([]);
  const [metadataProvenance, setMetadataProvenance] = useState<MetadataProvenanceView[]>([]);
  const [failedTasks, setFailedTasks] = useState<RunSnapshot[]>([]);
  const [continueInfo, setContinueInfo] = useState<SeriesContinue | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 首次加载、重试与刷新只认最新一次请求。本系列或全局的目录刷新静默重取，不闪加载态。
  const request = useLatestRequest({ refresh: { seriesId, area: 'catalog' }, onRefresh: () => { void load(true); } });

  const load = useCallback(
    async (silent: boolean, requireFresh = false) => {
      if (!seriesId || !request.isCurrent()) return;
      if (!silent) setLoading(true);
      setError(null);
      let failure: { error: unknown } | undefined;
      await request.run(
        async (signal) => {
          const res = await fetch(`/api/series/${seriesId}/context`, { headers: localeHeaders(), signal });
          await throwIfNotOk(res);
          return (await res.json()) as SeriesContextResponse;
        },
        {
          onSuccess: (data) => {
            setSeries(data.series);
            setBooks(data.books);
            setVolumeSummaries(data.volumes);
            setTags(data.tags);
            setAuthors(data.authors);
            setLinks(data.links);
            setMetadataVersion(data.metadata_version);
            setRelations(data.relations);
            setMetadataReviews(data.metadata_review.reviews);
            setMetadataProvenance(data.metadata_review.provenance);
            setFailedTasks(data.failed_tasks);
            setContinueInfo(data.continue);
          },
          onError: (err) => {
            console.error('Failed to load series context', err);
            setError(getApiErrorMessage(err, ''));
            failure = { error: err };
          },
          onSettled: () => setLoading(false),
        },
      );
      if (requireFresh && failure) throw failure.error;
    },
    [request, seriesId],
  );

  // A reload only refreshes this projection; committed actions own shared effects.
  const reload = useCallback(async (requireFresh = false) => {
    await load(true, requireFresh);
  }, [load]);

  useEffect(() => {
    if (seriesId) void load(false);
  }, [seriesId, load]);

  const { volumes, standaloneBooks } = useMemo(() => seriesVolumes(books, volumeSummaries), [books, volumeSummaries]);

  // retry：主数据加载失败后的重试入口，非静默重取（显示 loading、清除错误）。
  const retry = useCallback(() => {
    void load(false);
  }, [load]);

  return {
    loading,
    error,
    retry,
    series,
    books,
    volumes,
    standaloneBooks,
    tags,
    authors,
    links,
    metadataVersion,
    relations,
    metadataReviews,
    metadataProvenance,
    failedTasks,
    continueInfo,
    reload,
    setRelations,
    setMetadataReviews,
    setMetadataProvenance,
    setFailedTasks,
  };
}
