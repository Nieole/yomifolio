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
print_base=0
while (($#)); do
  case "$1" in
    --print-base) print_base=1; shift ;;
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
if ((print_base)); then exec git merge-base "$base" HEAD; fi
done_with() { echo "STRESS DONE exit=$1"; exit "$1"; }

command -v taskset >/dev/null 2>&1 || { echo "需要 taskset（Linux 的 util-linux）把进程钉到一个核上"; done_with 2; }
command -v flock >/dev/null 2>&1 || { echo "需要 flock（Linux 的 util-linux）认领核"; done_with 2; }

[[ $rounds =~ ^[1-9][0-9]*$ && $burners =~ ^[0-9]+$ ]] || usage
mkdir -p "$root/.tmp/stress" || done_with 2
out=$(mktemp -d "$root/.tmp/stress/run.XXXXXXXX") || done_with 2
echo "压测记录：$out"
if ((${#files[@]} == 0)); then
  fork=$(git merge-base "$base" HEAD) || { echo "找不到 $base 与 HEAD 的分叉点，用 --base 指定"; done_with 2; }
  # 用集合取交集，避免依赖 locale 的排序规则。每个枚举命令都必须成功，不能拿部分输出继续跑。
  python3 - "$fork" >"$out/expected.txt" <<'EOF' || done_with 2
import json, os, subprocess, sys

def changed(*args):
    paths = subprocess.check_output(['git', *args, '-z', '--', 'web/'])
    return {os.fsdecode(p[4:]) for p in paths.split(b'\0') if p.startswith(b'web/')}

paths = changed('diff', '--name-only', '--diff-filter=d', sys.argv[1])
paths.update(changed('ls-files', '--others', '--exclude-standard'))
listing = subprocess.check_output(['npx', 'vitest', 'list', '--filesOnly', '--json'], cwd='web')
entries = json.loads(listing)
if not isinstance(entries, list):
    sys.exit('vitest list 未返回文件列表')
tests = {os.path.relpath(item['file'], 'web') for item in entries}
for path in sorted(paths & tests):
    if '\n' in path:
        sys.exit(f'测试文件名含换行符：{path!r}')
    print(path)
EOF
  mapfile -t files <"$out/expected.txt" || done_with 2
  if ((${#files[@]} == 0)); then
    echo "相对 $base 没有改过的前端测试文件"
    done_with 0
  fi
else
  printf '%s\n' "${files[@]}" >"$out/expected.txt" || done_with 2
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
echo "核 $cpu，$burners 个空转进程，$rounds 轮，${#files[@]} 个文件：${files[*]}"

pids=()
trap 'kill "${pids[@]}" 2>/dev/null' EXIT
for _ in $(seq "$burners"); do
  taskset -c "$cpu" sh -c 'while :; do :; done' &
  pids+=($!)
done

failed_run=0
for ((i=1; i<=10#$rounds; i++)); do
  (cd web && taskset -c "$cpu" npx vitest run --maxWorkers=2 --reporter=json --outputFile="$out/r$i.json" "${files[@]}") >"$out/r$i.log" 2>&1 || {
    echo "FAIL 第 $i 轮 vitest 退出码 $?"
    failed_run=1
  }
done

python3 - "$out" "$rounds" "$root/web" "$failed_run" <<'EOF'
import collections, json, os, pathlib, sys

out, rounds, web = pathlib.Path(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
failed = bool(int(sys.argv[4]))
def relative(path):
    return os.path.relpath(os.path.join(web, path), web)

expected = {relative(p) for p in (out / 'expected.txt').read_text(encoding='utf-8').splitlines()}
red, first, broken = collections.Counter(), {}, []
for i in range(1, rounds + 1):
    try:
        report = json.loads((out / f'r{i}.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        broken.append(i)
        continue
    actual = {relative(r['name']) for r in report['testResults']}
    (out / f'r{i}.txt').write_text(''.join(f'{p}\n' for p in sorted(actual)), encoding='utf-8')
    for label, paths in [('漏测', expected - actual), ('额外执行', actual - expected)]:
        if paths:
            print(f'FAIL 第 {i} 轮{label}：{", ".join(sorted(paths))}')
            failed = True
    if report.get('success') is not True:
        print(f'FAIL 第 {i} 轮 vitest 报告失败，见 {out}/r{i}.json')
        failed = True
    for result in report['testResults']:
        name = relative(result['name'])
        failures = [a for a in result['assertionResults'] if a['status'] == 'failed']
        if result['status'] == 'failed' and not failures:
            red[(name, '（整个文件）')] += 1
            first.setdefault((name, '（整个文件）'), result.get('message') or '')
        for a in failures:
            red[(name, a['fullName'])] += 1
            first.setdefault((name, a['fullName']), (a.get('failureMessages') or [''])[0])
for i in broken:
    print(f'FAIL 第 {i} 轮没有产出结果，见 {out}/r{i}.log')
for (name, title), count in sorted(red.items()):
    message = first[(name, title)].strip().splitlines()
    print(f'FAIL {count}/{rounds} 轮  {name} > {title}')
    print(f'     {message[0][:200] if message else ""}')
if not red and not broken and not failed:
    print(f'{rounds} 轮全绿')
sys.exit(1 if red or broken or failed else 0)
EOF
done_with $?
