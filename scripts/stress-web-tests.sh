#!/usr/bin/env bash
# 在 CPU 争抢下连跑几轮前端测试，抓只在机器忙时才红的等待写法。
# vitest 与空转进程钉在同一个核上，只压这一个核；每轮的完整输出在 .tmp/stress/，
# 终端只列红过的用例和它红了几轮，最后一行固定是 `STRESS DONE exit=<n>`。

set -uo pipefail

usage() {
  cat >&2 <<'EOF'
用法：scripts/stress-web-tests.sh [--base <ref>] [--rounds <n>] [测试文件…]
不给文件时，挑相对 <ref>（默认环境变量 STRESS_BASE，再退到 main）分叉以来改过或新增的前端测试文件。
EOF
  exit 2
}

base=${STRESS_BASE:-main}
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
done_with() { echo "STRESS DONE exit=$1"; exit "$1"; }

command -v taskset >/dev/null 2>&1 || { echo "需要 taskset（Linux 的 util-linux）把进程钉到一个核上"; done_with 2; }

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

# 按工作树挑核：几棵树同时跑时多半各占一个核，不在同一个核上叠压力。
cpu=$(($(printf '%s' "$root" | cksum | cut -d' ' -f1) % $(nproc)))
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
