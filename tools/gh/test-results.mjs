// #379：分组退出码与逐项报告一起检查。缺少附件不能覆盖已经确认的失败。
export function collectShard(names, rc, summary) {
  const rows = Array.isArray(summary?.results) ? summary.results : [];
  const results = [], missing = [];
  for (const name of names) {
    const matches = rows.filter(r => r?.name === name);
    const failed = matches.find(r => r.ok === false);
    const row = matches.length === 1 ? matches[0] : null;
    if (failed) results.push({ ...failed, skipped: undefined });
    else if ((rc === 0 || rc === 1) && row?.ok === true && !row.skipped) results.push(row);
    else missing.push(name);
  }
  // 进程报错但没有任何逐项失败，不能把这一组当成全部通过。
  if (rc === 1 && !results.some(r => r.ok === false)) return { results: [], missing: names };
  return { results, missing };
}

// GitHub 可能没有创建排队中的作业，必须从原计划出发，而不能只遍历拿到的附件。
export function summarizeShards(jobs, shards) {
  const parts = jobs.map((job, i) => shards.get(i) ?? collectShard(job.only, null));
  const results = parts.flatMap(p => p.results).sort((a, b) => a.name.localeCompare(b.name));
  const missing = parts.flatMap(p => p.missing);
  const plan = [...results.filter(r => !r.skipped).map(r => r.name), ...missing];
  const code = results.some(r => r.ok === false) ? 1 : missing.length ? 3 : 0;
  return { plan, results, missing, code };
}
