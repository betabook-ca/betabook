//! Presentation of live goal periods. History pages use calendar months as cursors.
use std::collections::{BTreeMap, BTreeSet, HashMap};

use crate::goals::{
    GoalCadence, GoalPage, GoalRecord, GoalYearSummary, RecurringGoalSummary, SummarizedGoal,
};
use betabook_domain::goals::missed_archive_date;

use crate::DbError;

pub const PAGE_SIZE: usize = 5;

pub(crate) struct Dates<'a> {
    pub(crate) period_start: &'a str,
    pub(crate) period_end: &'a str,
    pub(crate) timezone: &'a str,
}

impl<'a> From<&'a GoalRecord> for Dates<'a> {
    fn from(p: &'a GoalRecord) -> Self {
        Self {
            period_start: &p.period_start,
            period_end: &p.period_end,
            timezone: &p.timezone,
        }
    }
}

struct Period<'a> {
    source: &'a GoalRecord,
    today: &'a str,
}

impl Period<'_> {
    fn met(&self) -> bool {
        self.source.progress >= self.source.target
    }
    fn missed(&self) -> bool {
        self.source.repeat == GoalCadence::None
            && !self.met()
            && self.source.period_end.as_str() < self.today
    }
    fn actionable(&self) -> bool {
        self.missed()
            && !self.source.archived
            && missed_archive_date(&self.source.period_end)
                .is_some_and(|cutoff| self.today < cutoff.as_str())
    }
    fn current(&self) -> bool {
        self.source.period_start.as_str() <= self.today
            && self.today <= self.source.period_end.as_str()
    }
    fn recorded(&self) -> bool {
        self.source.repeat != GoalCadence::None
            && (self.source.period_end.as_str() < self.today
                || (self.source.period_start.as_str() <= self.today
                    && self.met()
                    && self
                        .source
                        .completed_date
                        .as_deref()
                        .is_some_and(|d| d <= self.today)))
    }
    fn result_date(&self) -> &str {
        self.source
            .completed_date
            .as_deref()
            .unwrap_or(&self.source.period_end)
    }
    fn with_status(&self) -> SummarizedGoal {
        SummarizedGoal {
            record: self.source.clone(),
            missed: self.missed(),
            needs_action: self.actionable(),
            recurring: None,
        }
    }
}

pub struct HistoryWindow {
    pub from: String,
    pub until: String,
    pub anchor_month: String,
    pub has_more: bool,
    pub next_offset: usize,
}

fn month_index(date: &str) -> Result<i64, DbError> {
    let year = date.get(..4).and_then(|s| s.parse::<i64>().ok());
    let month = date.get(5..7).and_then(|s| s.parse::<i64>().ok());
    match (year, month) {
        (Some(y), Some(m @ 1..=12)) => Ok(y * 12 + m - 1),
        _ => Err(DbError::Column("periodStart")),
    }
}

fn month_name(index: i64) -> String {
    format!(
        "{:04}-{:02}",
        index.div_euclid(12),
        index.rem_euclid(12) + 1
    )
}

pub(crate) fn window<'a>(
    periods: impl IntoIterator<Item = Dates<'a>>,
    repeat: &str,
    offset: usize,
    anchor: Option<&str>,
    today: &impl Fn(&str) -> Result<String, DbError>,
) -> Result<HistoryWindow, DbError> {
    if anchor.is_some_and(|month| !betabook_domain::sends::is_real_iso_date(&format!("{month}-01")))
    {
        return Err(DbError::Column("anchorMonth"));
    }
    let mut candidates = Vec::new();
    let mut zones = HashMap::new();
    for d in periods {
        if !zones.contains_key(d.timezone) {
            zones.insert(d.timezone, today(d.timezone)?);
        }
        if d.period_start <= zones[d.timezone].as_str() {
            candidates.push(d);
        }
    }
    let Some(last) = candidates
        .iter()
        .min_by_key(|d| std::cmp::Reverse(d.period_start))
    else {
        let month = match anchor {
            Some(month) => month.to_owned(),
            None => month_name(month_index(&today("UTC")?)?),
        };
        return Ok(HistoryWindow {
            from: format!("{month}-01"),
            until: format!("{month}-01"),
            anchor_month: month,
            next_offset: offset,
            has_more: false,
        });
    };
    let day = zones[last.timezone].as_str();
    let latest = if candidates
        .iter()
        .any(|d| d.period_start <= day && day <= d.period_end)
    {
        day
    } else {
        last.period_start
    };
    let mut top = month_index(latest)?;
    if repeat == "year" {
        top = top.div_euclid(12) * 12 + 11;
    }
    if let Some(month) = anchor {
        top = top.min(month_index(month)?);
    }
    let mut first = top;
    for d in &candidates {
        first = first.min(month_index(d.period_start)?);
    }
    let available = (top - first + 1) as usize;
    let span = match repeat {
        "week" => 3,
        "year" => 60,
        _ => 12,
    };
    let offset = offset.min(available);
    let next_offset = offset + span.min(available - offset);
    Ok(HistoryWindow {
        from: format!("{}-01", month_name(top + 1 - next_offset as i64)),
        until: format!("{}-01", month_name(top + 1 - offset as i64)),
        has_more: next_offset < available,
        next_offset,
        anchor_month: month_name(top),
    })
}

fn year(date: &str) -> Result<i64, DbError> {
    date.get(..4)
        .and_then(|s| s.parse().ok())
        .ok_or(DbError::Column("year"))
}

fn recurring_history(
    periods: &[Period<'_>],
    id: i64,
    today: &impl Fn(&str) -> Result<String, DbError>,
) -> Result<Option<RecurringGoalSummary>, DbError> {
    let mut routine: Vec<_> = periods
        .iter()
        .filter(|p| p.source.id == id && p.source.repeat != GoalCadence::None)
        .collect();
    let recorded: Vec<_> = routine.iter().copied().filter(|p| p.recorded()).collect();
    if let Some(last) = recorded
        .iter()
        .min_by_key(|p| std::cmp::Reverse(&p.source.period_end))
    {
        let cadence = routine
            .iter()
            .find(|p| p.current())
            .map_or(last.source.repeat, |p| p.source.repeat);
        let w = window(
            routine.iter().map(|p| p.source.into()),
            cadence.as_str(),
            0,
            None,
            today,
        )?;
        routine.sort_by_key(|p| std::cmp::Reverse(&p.source.period_start));
        let recent: Vec<_> = routine
            .iter()
            .filter(|p| {
                p.source.period_start.as_str() >= w.from.as_str()
                    && p.source.period_start.as_str() < w.until.as_str()
                    && p.source.period_start.as_str() <= p.today
            })
            .map(|p| p.source.clone())
            .collect();
        return Ok(Some(RecurringGoalSummary {
            met: u32::try_from(recorded.iter().filter(|p| p.met()).count())
                .map_err(|_| DbError::Column("met"))?,
            total: u32::try_from(recorded.len()).map_err(|_| DbError::Column("total"))?,
            recent,
            has_more: w.has_more,
            anchor_month: w.anchor_month,
            next_offset: w.next_offset,
        }));
    }
    Ok(None)
}

pub fn summarize(
    rows: &[GoalRecord],
    view: &str,
    offset: usize,
    selected_year: Option<i64>,
    today: &impl Fn(&str) -> Result<String, DbError>,
) -> Result<GoalPage, DbError> {
    let mut zones = HashMap::new();
    for row in rows {
        let zone = row.timezone.as_str();
        if !zones.contains_key(zone) {
            zones.insert(zone, today(zone)?);
        }
    }
    let mut periods = Vec::with_capacity(rows.len());
    for source in rows {
        periods.push(Period {
            source,
            today: &zones[source.timezone.as_str()],
        });
    }
    if view == "active" {
        let mut active: Vec<_> = periods
            .iter()
            .filter(|g| {
                if g.source.repeat == GoalCadence::None {
                    !g.source.archived
                        && g.source.completed_date.is_none()
                        && (g.source.period_end.as_str() >= g.today || g.actionable())
                } else {
                    g.current()
                }
            })
            .collect();
        active.sort_by_key(|g| (&g.source.period_end, g.source.id));
        return Ok(GoalPage {
            goals: active.iter().map(|g| g.with_status()).collect(),
            total: Some(active.len()),
            ..Default::default()
        });
    }
    let current_year = match periods.first() {
        Some(p) => year(p.today)?,
        None => year(&today("UTC")?)?,
    };
    let mut years = BTreeSet::new();
    let mut results = Vec::new();
    for p in &periods {
        let result_year = if p.recorded() {
            year(&p.source.period_start)?
        } else if p.source.repeat == GoalCadence::None
            && (p.source.completed_date.is_some()
                || p.source.archived
                || (p.source.period_end.as_str() < p.today && !p.actionable()))
        {
            year(p.result_date())?
        } else {
            continue;
        };
        years.insert(result_year);
        results.push((result_year, p));
    }
    if years.is_empty() {
        years.insert(current_year);
    }
    let years: Vec<_> = years.into_iter().rev().collect();
    let year = selected_year.unwrap_or_else(|| {
        if years.contains(&current_year) {
            current_year
        } else {
            years[0]
        }
    });
    let mut achieved = BTreeSet::new();
    let mut groups = BTreeMap::<i64, &Period>::new();
    for (_, p) in results.iter().filter(|(y, _)| *y == year) {
        let once = p.source.repeat == GoalCadence::None;
        if (once && p.source.completed_date.is_some()) || (!once && p.met()) {
            achieved.insert(p.source.id);
        }
        let best = groups.entry(p.source.id).or_insert(*p);
        if once || (best.source.repeat != GoalCadence::None && p.result_date() > best.result_date())
        {
            *best = p;
        }
    }
    let mut ordered: Vec<_> = groups.into_values().collect();
    ordered.sort_by(|a, b| {
        b.result_date()
            .cmp(a.result_date())
            .then(b.source.id.cmp(&a.source.id))
    });
    let mut goals = Vec::new();
    for g in ordered.iter().skip(offset).take(PAGE_SIZE) {
        let mut output = g.with_status();
        output.recurring = recurring_history(&periods, g.source.id, today)?;
        goals.push(output);
    }
    Ok(GoalPage {
        goals,
        total: Some(ordered.len()),
        has_more: ordered.len() > offset.saturating_add(PAGE_SIZE),
        years: Some(years),
        summary: Some(GoalYearSummary {
            year,
            achieved: achieved.len(),
        }),
        celebrations: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn fixed_today(_: &str) -> Result<String, DbError> {
        Ok("2026-09-11".into())
    }

    fn period(
        id: i64,
        repeat: &str,
        start: &str,
        end: &str,
        completed: Option<&str>,
    ) -> GoalRecord {
        serde_json::from_value(json!({
            "id": id, "userId": "member", "kind": "days", "target": 1, "repeat": repeat,
            "timeframe": "custom", "gradeMatch": "exact", "tags": [], "archived": false,
            "timezone": "UTC", "today": "2026-09-11", "startDate": start, "endDate": end,
            "periodStart": start, "periodEnd": end, "progress": i64::from(completed.is_some()),
            "completedDate": completed
        }))
        .expect("goal period fixture")
    }

    #[test]
    fn history_groups_converted_goals_and_keeps_missed_decisions_in_active() -> Result<(), DbError>
    {
        let periods = [
            period(1, "week", "2026-08-03", "2026-08-09", Some("2026-08-03")),
            period(1, "none", "2026-09-01", "2026-09-30", Some("2026-09-02")),
            period(2, "none", "2026-08-01", "2026-08-31", None),
            period(3, "none", "2026-07-01", "2026-07-31", None),
        ];
        let active = json!(summarize(&periods, "active", 0, None, &fixed_today)?);
        assert_eq!(active["total"], 1);
        assert_eq!(active["goals"][0]["needsAction"], true);
        let history = json!(summarize(&periods, "completed", 0, None, &fixed_today)?);
        assert_eq!(history["total"], 2);
        assert_eq!(history["summary"], json!({"year":2026,"achieved":1}));
        assert_eq!(history["goals"][0]["repeat"], "none");
        assert_eq!(history["goals"][0]["recurring"]["total"], 1);
        assert_eq!(history["goals"][1]["missed"], true);
        Ok(())
    }

    #[test]
    fn history_rejects_invalid_anchor_even_without_periods() {
        assert!(window([], "week", 0, Some("2026x09"), &fixed_today).is_err());
    }

    #[test]
    fn history_handles_large_offsets() -> Result<(), DbError> {
        let page = summarize(&[], "completed", usize::MAX, None, &fixed_today)?;
        assert!(!page.has_more);
        Ok(())
    }

    #[test]
    fn yearly_history_paginates_five_calendar_years_with_stable_anchor() -> Result<(), DbError> {
        let periods = [
            period(1, "year", "2018-01-01", "2018-12-31", None),
            period(1, "year", "2026-01-01", "2026-12-31", None),
        ];
        let first = window(
            periods.iter().map(Dates::from),
            "year",
            0,
            None,
            &fixed_today,
        )?;
        assert_eq!(
            (&*first.from, &*first.until, &*first.anchor_month),
            ("2022-01-01", "2027-01-01", "2026-12")
        );
        assert!(first.has_more);
        let second = window(
            periods.iter().map(Dates::from),
            "year",
            first.next_offset,
            Some(&first.anchor_month),
            &fixed_today,
        )?;
        assert_eq!(
            (&*second.from, &*second.until),
            ("2018-01-01", "2022-01-01")
        );
        assert!(!second.has_more);
        Ok(())
    }
}
