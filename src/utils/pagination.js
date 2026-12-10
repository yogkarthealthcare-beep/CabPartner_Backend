const AppError = require('./AppError');

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function combineWhere(baseWhere = {}, extraCondition) {
  if (!extraCondition) return baseWhere;
  if (Object.keys(baseWhere).length === 0) return extraCondition;
  return { AND: [baseWhere, extraCondition] };
}

async function paginatePrismaQuery({
  model,
  where = {},
  include,
  orderBy = [{ createdAt: 'desc' }, { id: 'desc' }],
  page = DEFAULT_PAGE,
  limit = DEFAULT_LIMIT,
  cursor
}) {
  const safePage = Math.max(1, Number(page) || DEFAULT_PAGE);
  const safeLimit = Math.min(MAX_LIMIT, Math.max(1, Number(limit) || DEFAULT_LIMIT));

  const totalItems = await model.count({ where });
  const totalPages = Math.max(1, Math.ceil(totalItems / safeLimit));

  if (cursor) {
    const cursorRecord = await model.findUnique({
      where: { id: cursor },
      select: { id: true, createdAt: true }
    });

    if (!cursorRecord) {
      throw new AppError(`Invalid pagination cursor: ${cursor}`, 400);
    }

    const keysetCondition = {
      OR: [
        { createdAt: { lt: cursorRecord.createdAt } },
        {
          AND: [
            { createdAt: cursorRecord.createdAt },
            { id: { lt: cursorRecord.id } }
          ]
        }
      ]
    };

    const rows = await model.findMany({
      where: combineWhere(where, keysetCondition),
      take: safeLimit + 1,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(include ? { include } : {})
    });

    const hasMore = rows.length > safeLimit;
    const items = hasMore ? rows.slice(0, safeLimit) : rows;
    const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].id : null;

    return {
      items,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total: totalItems,
        totalPages,
        hasNext: hasMore,
        total_items: totalItems,
        total_pages: totalPages,
        has_more: hasMore,
        next_page: hasMore ? safePage + 1 : null,
        next_cursor: nextCursor
      }
    };
  }

  const skip = (safePage - 1) * safeLimit;
  const items = await model.findMany({
    where,
    skip,
    take: safeLimit,
    orderBy,
    ...(include ? { include } : {})
  });

  const hasMore = skip + items.length < totalItems;
  const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].id : null;

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total_items: totalItems,
      total_pages: totalPages,
      has_more: hasMore,
      next_page: hasMore ? safePage + 1 : null,
      next_cursor: nextCursor
    }
  };
}

module.exports = {
  DEFAULT_PAGE,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  paginatePrismaQuery
};
