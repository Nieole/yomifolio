#!/usr/bin/env bash
# 在 CPU 争抢下连跑几轮前端测试，抓只在机器忙时才红的等待写法。
# vitest 与空转进程钉在一个没有别的压测占着的核上，只压这一个核；每轮的完整输出在 .tmp/stress/，
# 终端只列红过的用例和它红了几轮，最后一行固定是 `STRESS DONE exit=<n>`。

set -uo pipefail

usage() {
  cat >&2 <<'EOF'
用法：scripts/stress-web-tests.sh [--base <ref>] [--rounds <n>] [测试文件…]
不给文件时，挑相对 <ref> 分叉以来改过或新增的前端测试文件。<ref> 依次取 --base、环境变量 STRESS_BASE、
本分支记下的基点（scripts/new-worktree.sh 建分支时写进 branch.<分支>.stressBase），最后退到 main。
EOF
  exit 2
}

base=${STRESS_BASE:-}
rounds=${STRESS_ROUNDS:-5}
burners=${STRESS_BURNERS:-4}
files=()
while (($#)); do
  case "$1" in
    --base) base=${2:?}; shift 2 ;;
    --rounds) rounds=${2:?}; shift 2 ;;
    -h | --help) usage ;;
    -*) usage ;;
    *) files+=("${1#web/}"); shift ;;
  esac
done

root=$(git rev-parse --show-toplevel) || exit 2
cd "$root" || exit 2
if [[ -z $base ]]; then
  # 从集成分支切出的票分支要比它的基点，比 main 就会把整条集成分支改过的测试都压一遍。
  branch=$(git symbolic-ref --quiet --short HEAD) && base=$(git config "branch.$branch.stressBase")
  if [[ -n $base ]] && ! git rev-parse --verify --quiet "$base^{commit}" >/dev/null; then
    echo "本分支记下的基点 $base 已不存在，改比 main"
    base=
  fi
  base=${base:-main}
fi
done_with() { echo "STRESS DONE exit=$1"; exit "$1"; }

command -v taskset >/dev/null 2>&1 || { echo "需要 taskset（Linux 的 util-linux）把进程钉到一个核上"; done_with 2; }
command -v flock >/dev/null 2>&1 || { echo "需要 flock（Linux 的 util-linux）认领核"; done_with 2; }

if ((${#files[@]} == 0)); then
  fork=$(git merge-base "$base" HEAD) || { echo "找不到 $base 与 HEAD 的分叉点，用 --base 指定"; done_with 2; }
  # 已提交、未提交、未跟踪的都算：交付前跑它时，改动往往还没提交。哪些文件算前端测试以 vitest
  # 自己的 include 为准（vitest list），不在这里另记一份规则。
  tests=$(cd web && npx vitest list --filesOnly) || { echo "vitest list 失败，列不出前端测试文件"; done_with 2; }
  mapfile -t files < <(comm -12 \
    <({ git diff --name-only --diff-filter=d "$fork"; git ls-files --others --exclude-standard; } | sed -n 's#^web/##p' | sort -u) \
    <(printf '%s\n' "$tests" | sort -u))
  if ((${#files[@]} == 0)); then
    echo "相对 $base 没有改过的前端测试文件"
    done_with 0
  fi
fi

# 每次压测独占一个核：从按工作树算出的核起，认领第一个没有别的压测占着的核，退出时释放。几次压测叠在
# 一个核上，负载跟着翻倍，各文件冷启动的首个用例就会被压过 5 秒的期限，红的不是等待写法。锁放在各工作树
# 共享的 git 公共目录里；核全被占着就排队等。
locks=$(git rev-parse --path-format=absolute --git-common-dir)/stress-cpu
mkdir -p "$locks" || done_with 2
cores=$(nproc)
first=$(($(printf '%s' "$root" | cksum | cut -d' ' -f1) % cores))
cpu=
for offset in $(seq 0 $((cores - 1))); do
  candidate=$(((first + offset) % cores))
  exec {lock}>"$locks/$candidate.lock"
  if flock -n "$lock"; then cpu=$candidate; break; fi
  exec {lock}>&-
done
if [[ -z $cpu ]]; then
  echo "每个核都有压测在跑，排队等核 $first"
  exec {lock}>"$locks/$first.lock"
  flock "$lock"
  cpu=$first
fi
out=$root/.tmp/stress
rm -rf "$out" && mkdir -p "$out"
echo "核 $cpu，$burners 个空转进程，$rounds 轮，${#files[@]} 个文件：${files[*]}"

pids=()
trap 'kill "${pids[@]}" 2>/dev/null' EXIT
for _ in $(seq "$burners"); do
  taskset -c "$cpu" sh -c 'while :; do :; done' &
  pids+=($!)
done

for i in $(seq "$rounds"); do
  (cd web && taskset -c "$cpu" npx vitest run --maxWorkers=2 --reporter=json --outputFile="$out/r$i.json" "${files[@]}") >"$out/r$i.log" 2>&1
done

python3 - "$out" "$rounds" "$root/web" <<'EOF'
import collections, json, os, pathlib, sys

out, rounds, web = pathlib.Path(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
red, first, broken = collections.Counter(), {}, []
for i in range(1, rounds + 1):
    try:
        report = json.loads((out / f'r{i}.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        broken.append(i)
        continue
    for result in report['testResults']:
        name = os.path.relpath(result['name'], web)
        failed = [a for a in result['assertionResults'] if a['status'] == 'failed']
        if result['status'] == 'failed' and not failed:
            red[(name, '（整个文件）')] += 1
            first.setdefault((name, '（整个文件）'), result.get('message') or '')
        for a in failed:
            red[(name, a['fullName'])] += 1
            first.setdefault((name, a['fullName']), (a.get('failureMessages') or [''])[0])
for i in broken:
    print(f'FAIL 第 {i} 轮没有产出结果，见 {out}/r{i}.log')
for (name, title), count in sorted(red.items()):
    message = first[(name, title)].strip().splitlines()
    print(f'FAIL {count}/{rounds} 轮  {name} > {title}')
    print(f'     {message[0][:200] if message else ""}')
if not red and not broken:
    print(f'{rounds} 轮全绿')
sys.exit(1 if red or broken else 0)
EOF
done_with $?
