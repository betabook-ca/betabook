use crate::executor::{DbError, DbExecutor, DbParam};
use serde::Serialize;

pub async fn dismiss_feature_announcement<D: DbExecutor>(
    db: &D,
    user_id: &str,
    feature_id: &str,
) -> Result<(), DbError> {
    db.execute(
        "INSERT OR IGNORE INTO feature_announcement_dismissals (user_id, feature_id) VALUES (?, ?)",
        &[
            DbParam::Text(user_id.to_string()),
            DbParam::Text(feature_id.to_string()),
        ],
    )
    .await?;
    Ok(())
}

pub async fn upsert_product_tour_status<D: DbExecutor>(
    db: &D,
    user_id: &str,
    tour_id: &str,
    version: i64,
    status: &str,
) -> Result<(), DbError> {
    db.execute(
        "INSERT INTO user_product_tours (user_id, tour_id, version, status)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, tour_id) DO UPDATE SET
           version = excluded.version,
           status = excluded.status
         WHERE user_product_tours.version <= excluded.version
           AND (
             excluded.status <> 'dismissed'
             OR user_product_tours.version < excluded.version
             OR user_product_tours.status <> 'completed'
           )",
        &[
            DbParam::Text(user_id.to_string()),
            DbParam::Text(tour_id.to_string()),
            DbParam::Int(version),
            DbParam::Text(status.to_string()),
        ],
    )
    .await?;
    Ok(())
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProductTourProgressRow {
    pub tour_id: String,
    pub version: i64,
    #[cfg_attr(
        feature = "api-spec",
        schemars(with = "betabook_domain::wire::TourStatus")
    )]
    pub status: String,
}

#[cfg_attr(feature = "api-spec", derive(schemars::JsonSchema))]
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProductTourState {
    pub returning: bool,
    pub progress: Vec<ProductTourProgressRow>,
}

pub async fn get_product_tour_state<D: DbExecutor>(
    db: &D,
    user_id: &str,
) -> Result<Option<ProductTourState>, DbError> {
    let Some(owner) = db
        .query_one(
            "SELECT product_tour_returning AS productTourReturning FROM user WHERE id = ? LIMIT 1",
            &[DbParam::Text(user_id.to_string())],
        )
        .await?
    else {
        return Ok(None);
    };
    let returning = owner.get_i64("productTourReturning")? == 1;
    let rows = db
        .query_all(
            "SELECT tour_id AS tourId, version, status FROM user_product_tours WHERE user_id = ?",
            &[DbParam::Text(user_id.to_string())],
        )
        .await?;
    let progress = rows
        .into_iter()
        .map(|row| {
            Ok(ProductTourProgressRow {
                tour_id: row.get_string("tourId")?,
                version: row.get_i64("version")?,
                status: row.get_string("status")?,
            })
        })
        .collect::<Result<Vec<_>, DbError>>()?;
    Ok(Some(ProductTourState {
        returning,
        progress,
    }))
}
