import { BRANCH_C_WORKS } from '../src/lib/branchCWorks';
import { createBranchWork } from '../src/lib/branchWorks';
import { WorkFlowError } from '../src/lib/branchWorkFlow';
import prisma from '../src/lib/prisma';

async function main() {
  let added = 0;
  let already = 0;
  const start = Date.now();
  for (const [index, work] of BRANCH_C_WORKS.entries()) {
    try {
      await createBranchWork({
        branch: 'C',
        title: work.title,
        requirement: work.requirement,
        minutes: 30,
        createdAt: new Date(start + index),
      });
      added += 1;
    } catch (error) {
      if (error instanceof WorkFlowError && error.code === 'DUPLICATE') {
        already += 1;
        continue;
      }
      throw error;
    }
  }
  console.log(`Branch C works: added ${added}, already there ${already}, list ${BRANCH_C_WORKS.length}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
