import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { CreateSurveyResponseDto } from './dto/survey.dto.js';
import { SurveysRepository } from './surveys.repository.js';

const PAGE = 50;

@Injectable()
export class SurveysService {
  constructor(
    private readonly surveys: SurveysRepository,
    private readonly audit: AuditService,
  ) {}

  async answer(dto: CreateSurveyResponseDto): Promise<void> {
    const { consent: _consent, contact, wantsToJoin = false, ...answers } = dto;
    await this.surveys.create({
      ...answers,
      wantsToJoin,
      // A contact typed then unticked is not ours to keep.
      contact: wantsToJoin ? contact : null,
    });
  }

  async list(actorId: string, cursor?: string) {
    const [rows, summary] = await Promise.all([
      this.surveys.list(PAGE + 1, cursor),
      this.surveys.summary(),
    ]);
    // Answers can carry an e-mail or a phone: who looked is kept.
    await this.audit.record({
      actorId,
      action: 'admin.survey.read',
      entity: 'survey',
    });
    return {
      summary,
      items: rows.slice(0, PAGE),
      nextCursor: rows.length > PAGE ? rows[PAGE - 1].id : null,
    };
  }
}
