import { active, days, defaultRates, priorities, readiness, quoteStatuses, round, statuses, totals } from '../shared/domain.js';
import { aiService } from './aiService.js';

const highestRisk = risks =>
  risks.reduce(
    (level, risk) => (priorities.indexOf(risk.severity) > priorities.indexOf(level) ? risk.severity : level),
    'Low'
  );

function groupByParent(rows) {
  const map = new Map();
  for (const row of rows) {
    let bucket = map.get(row.parentId);
    if (!bucket) {
      bucket = [];
      map.set(row.parentId, bucket);
    }
    bucket.push(row);
  }
  return map;
}

export async function loadWorkspaceBundle(db, user, options = {}) {
  const allTenders = await db.list('tenders', user.id);
  const { from = '', to = '' } = options;

  const tenders = allTenders.filter(t => {
    if (from && t.deadline < from) return false;
    if (to && t.deadline > to) return false;
    return true;
  });

  const tenderIds = tenders.map(t => t.id);

  // Batch load child collections without loading binary document content
  const [docs, boqItems, requirements, assessments, quotes, projects, activityRes] = await Promise.all([
    db.listByParentIds('tender_documents', tenderIds, { exclude: ['content'] }),
    db.listByParentIds('boq_items', tenderIds),
    db.listByParentIds('compliance_requirements', tenderIds),
    db.listByParentIds('risk_assessments', tenderIds),
    db.listByParentIds('quotations', tenderIds),
    db.listByParentIds('projects', tenderIds),
    db.queryActivity(user.id, { limit: options.activityLimit ?? 20, offset: 0 })
  ]);

  const quoteIds = quotes.map(q => q.id);
  const projectIds = projects.map(p => p.id);

  const [quoteItems, projectTasks, projectMilestones, readNotifications] = await Promise.all([
    db.listByParentIds('quotation_items', quoteIds),
    db.listByParentIds('project_tasks', projectIds),
    db.listByParentIds('project_milestones', projectIds),
    db.list('notifications', user.id)
  ]);

  return {
    tenders,
    docsByTender: groupByParent(docs),
    boqByTender: groupByParent(boqItems),
    reqByTender: groupByParent(requirements),
    assessmentByTender: new Map(assessments.map(a => [a.parentId, a])),
    quoteByTender: new Map(quotes.map(q => [q.parentId, q])),
    quoteItemsByQuote: groupByParent(quoteItems),
    projectByTender: new Map(projects.map(p => [p.parentId, p])),
    projects,
    tasksByProject: groupByParent(projectTasks),
    milestonesByProject: groupByParent(projectMilestones),
    readNotifications,
    recentActivity: activityRes.items
  };
}

export function buildTenderSummary(tender, bundle) {
  const documents = bundle.docsByTender.get(tender.id) ?? [];
  const boq = bundle.boqByTender.get(tender.id) ?? [];
  const requirements = bundle.reqByTender.get(tender.id) ?? [];
  const quote = bundle.quoteByTender.get(tender.id);
  const estimate = totals(boq, tender.rates ?? defaultRates);
  const risks = aiService.analyzeTenderRisk({ tender, documents, requirements, estimate });

  return {
    ...tender,
    risk: highestRisk(risks),
    openCompliance: requirements.filter(r => ['Pending', 'Missing'].includes(r.status)).length,
    quoteStatus: quote?.status,
    estimateTotal: estimate.total,
    documentCount: documents.length
  };
}

export function buildNotifications(user, bundle) {
  const readSet = new Set(bundle.readNotifications.map(r => r.key));
  const alerts = [];

  function addAlert(id, title, description, priority, link, timestamp) {
    alerts.push({ id, title, description, priority, link, timestamp, read: readSet.has(id) });
  }

  if (user.alerts) {
    for (const tender of bundle.tenders.filter(active)) {
      const url = '/tenders/' + tender.id;
      const left = days(tender.deadline);
      const requirements = bundle.reqByTender.get(tender.id) ?? [];
      const documents = bundle.docsByTender.get(tender.id) ?? [];
      const boq = bundle.boqByTender.get(tender.id) ?? [];
      const quote = bundle.quoteByTender.get(tender.id);
      const estimate = totals(boq, tender.rates ?? defaultRates);
      const risks = aiService.analyzeTenderRisk({ tender, documents, requirements, estimate });

      if (['Draft', 'Under Review', 'Bid Preparation'].includes(tender.status) && left > 0 && left <= 7) {
        addAlert(tender.id + '-deadline-' + tender.deadline, 'Tender deadline approaching', tender.title, left <= 3 ? 'High' : 'Medium', url, tender.updatedAt);
      }
      for (const row of requirements) {
        if (row.status === 'Missing') {
          addAlert(row.id + '-missing-' + row.updatedAt, 'Missing compliance document', row.missingDocument || row.document || row.name, row.priority, url + '/compliance', row.updatedAt);
        }
        if (row.expiry && days(row.expiry) <= 14 && row.status !== 'Not Applicable') {
          addAlert(row.id + '-expiry-' + row.expiry, 'Requirement expiry', row.name, row.priority, url + '/compliance', row.updatedAt);
        }
      }
      if (quote?.status === 'Under Review') {
        addAlert(quote.id + '-review-' + quote.updatedAt, 'Quotation pending approval', quote.project, 'Medium', url + '/quotation', quote.updatedAt);
      }
      const level = highestRisk(risks);
      if (['High', 'Critical'].includes(level)) {
        addAlert(tender.id + '-risk-' + level, 'Elevated tender risk', tender.title, level, url + '/risk', tender.updatedAt);
      }
    }

    for (const project of bundle.projects.filter(row => row.status !== 'Complete')) {
      const tasks = bundle.tasksByProject.get(project.id) ?? [];
      const milestones = bundle.milestonesByProject.get(project.id) ?? [];
      for (const row of tasks) {
        if (row.status !== 'Complete' && days(row.due) <= 0) {
          addAlert(row.id + '-overdue-' + row.due, 'Overdue project task', row.name, row.priority, '/projects/' + project.id, row.updatedAt);
        }
      }
      for (const row of milestones) {
        if (row.status !== 'Complete' && days(row.due) > 0 && days(row.due) <= 14) {
          addAlert(row.id + '-upcoming-' + row.due, 'Project milestone approaching', row.name, 'Medium', '/projects/' + project.id, row.updatedAt);
        }
      }
    }
  }

  return alerts.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export async function computeAnalytics(db, user, { from = '', to = '' } = {}) {
  const bundle = await loadWorkspaceBundle(db, user, { from, to, activityLimit: 10 });
  const tenderByStatus = Object.fromEntries(statuses.map(s => [s, 0]));
  const riskDistribution = Object.fromEntries(priorities.map(p => [p, 0]));
  const complianceCounts = { Complete: 0, Pending: 0, Missing: 0, 'Not Applicable': 0 };
  const quoteByStatus = Object.fromEntries(quoteStatuses.map(s => [s, 0]));

  let activeCount = 0;
  let pipelineValue = 0;
  let wonValue = 0;
  let totalNonArchivedValue = 0;
  let nonArchivedCount = 0;
  let upcomingDeadlines7d = 0;
  let overdueDeadlines = 0;
  let totalBoqEstimate = 0;
  let totalQuotedValue = 0;
  let quoteCount = 0;

  const allReqs = [];
  const upcomingDeadlineItems = [];

  for (const t of bundle.tenders) {
    tenderByStatus[t.status] = (tenderByStatus[t.status] ?? 0) + 1;
    const isActive = active(t);
    const left = days(t.deadline);

    if (t.status !== 'Archived') {
      nonArchivedCount++;
      totalNonArchivedValue = round(totalNonArchivedValue + Number(t.value ?? 0));
    }

    if (isActive) {
      activeCount++;
      pipelineValue = round(pipelineValue + Number(t.value ?? 0));
      if (t.status !== 'Submitted') {
        if (left > 0 && left <= 7) {
          upcomingDeadlines7d++;
          upcomingDeadlineItems.push({ id: t.id, title: t.title, reference: t.reference, deadline: t.deadline, daysLeft: left, status: t.status });
        } else if (left <= 0) {
          overdueDeadlines++;
        }
      }
    } else if (t.status === 'Won') {
      wonValue = round(wonValue + Number(t.value ?? 0));
    }

    const docs = bundle.docsByTender.get(t.id) ?? [];
    const boq = bundle.boqByTender.get(t.id) ?? [];
    const reqs = bundle.reqByTender.get(t.id) ?? [];
    const est = totals(boq, t.rates ?? defaultRates);
    if (boq.length > 0 && isActive) {
      totalBoqEstimate = round(totalBoqEstimate + est.total);
    }

    if (isActive) {
      const risks = aiService.analyzeTenderRisk({ tender: t, documents: docs, requirements: reqs, estimate: est });
      const level = highestRisk(risks);
      riskDistribution[level] = (riskDistribution[level] ?? 0) + 1;
    }

    for (const r of reqs) {
      allReqs.push(r);
      complianceCounts[r.status] = (complianceCounts[r.status] ?? 0) + 1;
    }

    const quote = bundle.quoteByTender.get(t.id);
    if (quote) {
      quoteCount++;
      quoteByStatus[quote.status] = (quoteByStatus[quote.status] ?? 0) + 1;
      const items = bundle.quoteItemsByQuote.get(quote.id) ?? [];
      if (items.length) {
        totalQuotedValue = round(totalQuotedValue + totals(items, quote.rates ?? defaultRates).total);
      }
    }
  }

  upcomingDeadlineItems.sort((a, b) => a.deadline.localeCompare(b.deadline));

  const decidedCount = tenderByStatus.Won + tenderByStatus.Lost;
  const winRatePercent = decidedCount > 0 ? round((100 * tenderByStatus.Won) / decidedCount) : null;

  const projectByStatus = { Planning: 0, 'In Progress': 0, 'On Hold': 0, Complete: 0 };
  let totalBudget = 0;
  let totalEstimatedCost = 0;
  let totalActualCost = 0;
  let progressSum = 0;
  let totalTasks = 0;
  let completedTasks = 0;
  let overdueTasks = 0;
  let totalMilestones = 0;
  let completedMilestones = 0;

  for (const p of bundle.projects) {
    projectByStatus[p.status] = (projectByStatus[p.status] ?? 0) + 1;
    totalBudget = round(totalBudget + Number(p.budget ?? 0));
    totalEstimatedCost = round(totalEstimatedCost + Number(p.estimated ?? 0));
    totalActualCost = round(totalActualCost + Number(p.actual ?? 0));
    progressSum += Number(p.progress ?? 0);

    const tasks = bundle.tasksByProject.get(p.id) ?? [];
    for (const task of tasks) {
      totalTasks++;
      if (task.status === 'Complete') completedTasks++;
      else if (days(task.due) <= 0 && p.status !== 'Complete') overdueTasks++;
    }

    const milestones = bundle.milestonesByProject.get(p.id) ?? [];
    for (const m of milestones) {
      totalMilestones++;
      if (m.status === 'Complete') completedMilestones++;
    }
  }

  return {
    dateRange: { from: from || null, to: to || null, dateField: 'tender.deadline' },
    tenders: {
      total: bundle.tenders.length,
      nonArchived: nonArchivedCount,
      active: activeCount,
      submitted: tenderByStatus.Submitted,
      won: tenderByStatus.Won,
      lost: tenderByStatus.Lost,
      archived: tenderByStatus.Archived,
      byStatus: tenderByStatus,
      winRatePercent,
      pipelineValue,
      wonValue,
      averageTenderValue: nonArchivedCount > 0 ? round(totalNonArchivedValue / nonArchivedCount) : 0,
      upcomingDeadlines7d,
      overdueDeadlines,
      upcomingDeadlineItems: upcomingDeadlineItems.slice(0, 5)
    },
    compliance: {
      total: allReqs.length,
      complete: complianceCounts.Complete,
      pending: complianceCounts.Pending,
      missing: complianceCounts.Missing,
      notApplicable: complianceCounts['Not Applicable'],
      openCount: complianceCounts.Pending + complianceCounts.Missing,
      readinessPercent: readiness(allReqs)
    },
    riskDistribution,
    quotations: {
      total: quoteCount,
      byStatus: quoteByStatus,
      totalQuotedValue
    },
    financialSummary: {
      activePipelineEstimatedValue: pipelineValue,
      activeBoqEstimatedTotal: totalBoqEstimate,
      awardedContractValue: wonValue,
      totalQuotedValue,
      projectBudgetTotal: totalBudget,
      projectEstimatedCostTotal: totalEstimatedCost,
      projectActualSpendTotal: totalActualCost
    },
    projects: {
      total: bundle.projects.length,
      active: projectByStatus['In Progress'],
      byStatus: projectByStatus,
      averageProgress: bundle.projects.length ? round(progressSum / bundle.projects.length) : 0,
      totalBudget,
      totalEstimatedCost,
      totalActualCost,
      totalTasks,
      completedTasks,
      overdueTasks,
      totalMilestones,
      completedMilestones
    },
    recentActivity: bundle.recentActivity,
    definitions: {
      pipelineValue: 'Sum of estimated tender.value across active tenders (excluding Won, Lost, and Archived). Not realized revenue.',
      wonValue: 'Sum of estimated tender.value across Won tenders. Represents awarded contract value.',
      winRatePercent: 'Won / (Won + Lost) * 100. Null when no tenders are Won or Lost.',
      totalQuotedValue: 'Sum of quotation totals (including allowances and tax) across saved quotations.'
    }
  };
}
