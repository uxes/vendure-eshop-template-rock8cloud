import {MigrationInterface, QueryRunner} from "typeorm";

export class Legal1798549617549 implements MigrationInterface {

   public async up(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`CREATE TABLE "withdrawal" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "name" character varying NOT NULL, "orderCode" character varying NOT NULL, "email" character varying NOT NULL, "note" text NOT NULL DEFAULT '', "verified" boolean NOT NULL DEFAULT false, "id" SERIAL NOT NULL, CONSTRAINT "PK_840e247aaad3fbd4e18129122a2" PRIMARY KEY ("id"))`, undefined);
        await queryRunner.query(`ALTER TABLE "global_settings" ADD "customFieldsSeller" text`, undefined);
        await queryRunner.query(`ALTER TABLE "global_settings" ADD "customFieldsTermstext" text`, undefined);
        await queryRunner.query(`ALTER TABLE "global_settings" ADD "customFieldsPrivacytext" text`, undefined);
   }

   public async down(queryRunner: QueryRunner): Promise<any> {
        await queryRunner.query(`ALTER TABLE "global_settings" DROP COLUMN "customFieldsPrivacytext"`, undefined);
        await queryRunner.query(`ALTER TABLE "global_settings" DROP COLUMN "customFieldsTermstext"`, undefined);
        await queryRunner.query(`ALTER TABLE "global_settings" DROP COLUMN "customFieldsSeller"`, undefined);
        await queryRunner.query(`DROP TABLE "withdrawal"`, undefined);
   }

}
