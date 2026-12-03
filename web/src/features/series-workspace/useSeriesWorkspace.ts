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
import { useLatestRequest, VOID, type Load, type ReadOutcome, type WriteHandlers } from '../../hooks/useLatestRequest';
import { seriesVolumes, type SeriesVolume } from './volumes';

interface UseSeriesWorkspaceParams {
  seriesId: string | undefined;
}

/**
 * SeriesCommandOutcome 是一次命令的结局。done 带写的答复与随后那次重读的命运：重读被推送或别处的刷新取代时，
 * 是取代链最后那次的命运。failed 是写失败，void 是写或重读完成时页面已经失效。
 */
export type SeriesCommandOutcome<T> =
  | { status: 'done'; value: T; refresh: 'landed' | 'failed' }
  | { status: 'failed'; error: unknown }
  | { status: 'void' };

export interface SeriesWorkspace {
  seriesId: string | undefined;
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
  /** reload 静默重取上下文，结局按取数原语的交接规则：被推送或别处的刷新取代时，拿到最后那次的命运。 */
  reload: () => Promise<ReadOutcome<SeriesContextResponse>>;
  /**
   * command 在本系列上执行一次写，写完成后静默重读上下文，不在本地修补投影。写走取数原语的 write：handler 与
   * 声明的失效照 WriteHandlers，只在页面仍有效时调用 handler。返回 SeriesCommandOutcome，「已写入但刷新失败」
   * 这类提示看它的 refresh。
   */
  command: <T>(send: Load<T>, handlers?: WriteHandlers<T>) => Promise<SeriesCommandOutcome<T>>;
}

/**
 * useSeriesWorkspace 是一个系列的工作区：上下文投影、本系列与全局目录刷新的订阅，以及在本系列上执行命令的能力。
 * 系列页与阅读器共用。投影只由 load 写入：书序与分卷照服务端，不在前端重排；只认最新一次请求，刷新到来时静默
 * 重取，命令写完也重取。一次挂载只对应一个系列：seriesId 只会从没有变成有（阅读器要等书信息落地才知道系列），
 * 换系列就是换页面实例（mm-adr-0021）。
 */
export function useSeriesWorkspace({ seriesId }: UseSeriesWorkspaceParams): SeriesWorkspace {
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

  // 首次加载、重试、刷新与命令后的重读只认最新一次请求。本系列或全局的目录刷新静默重取，不闪加载态。
  const request = useLatestRequest({ refresh: { seriesId, area: 'catalog' }, onRefresh: () => { void load(true); } });

  const load = useCallback(
    async (silent: boolean): Promise<ReadOutcome<SeriesContextResponse>> => {
      if (!seriesId || !request.isCurrent()) return VOID;
      if (!silent) setLoading(true);
      setError(null);
      return request.run(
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
          },
          onSettled: () => setLoading(false),
        },
      );
    },
    [request, seriesId],
  );

  const reload = useCallback(() => load(true), [load]);

  const command = useCallback(
    async <T>(send: Load<T>, handlers?: WriteHandlers<T>): Promise<SeriesCommandOutcome<T>> => {
      const written = await request.write(send, handlers);
      if (written.status !== 'done') return written;
      const refreshed = await load(true);
      if (refreshed.status === 'void') return VOID;
      return { status: 'done', value: written.value, refresh: refreshed.status };
    },
    [request, load],
  );

  useEffect(() => {
    if (seriesId) void load(false);
  }, [seriesId, load]);

  const { volumes, standaloneBooks } = useMemo(() => seriesVolumes(books, volumeSummaries), [books, volumeSummaries]);

  // retry：主数据加载失败后的重试入口，非静默重取（显示 loading、清除错误）。
  const retry = useCallback(() => {
    void load(false);
  }, [load]);

  return {
    seriesId,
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
    command,
  };
}
