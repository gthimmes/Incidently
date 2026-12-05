import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createJiraIssue } from "@/lib/jira";
import { route, ApiError } from "@/lib/api";

export const POST = route<{ id: string }>("responder", async ({ params, user }) => {
  const item = await prisma.actionItem.findUniqueOrThrow({
    where: { id: params.id },
    include: { incident: true, jiraLinks: true },
  });
  if (item.jiraLinks.length > 0) throw new ApiError(409, `already linked to ${item.jiraLinks[0].issueKey}`);
  let issue;
  try {
    issue = await createJiraIssue({
      summary: `[INC-${item.incident.number}] ${item.title}`,
      description: `${item.description ?? item.title}\n\nRemediation from incident INC-${item.incident.number}: ${item.incident.title}\nPriority: ${item.priority}`,
    });
  } catch (e) {
    throw new ApiError(502, e instanceof Error ? e.message : String(e));
  }
  const link = await prisma.jiraLink.create({
    data: {
      issueKey: issue.key,
      issueUrl: issue.url,
      issueSummary: issue.summary,
      issueStatus: issue.status,
      actionItemId: item.id,
      incidentId: item.incidentId,
    },
  });
  await prisma.incidentEvent.create({
    data: {
      incidentId: item.incidentId,
      kind: "jira_linked",
      message: `Jira issue ${issue.key} created for "${item.title}"`,
      userId: user.id,
    },
  });
  return NextResponse.json(link, { status: 201 });
});
