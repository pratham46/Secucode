using System;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Secucode.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class CollegePlatform : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "BankQuestionId",
                table: "questions",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Marks",
                table: "questions",
                type: "int",
                nullable: false,
                defaultValue: 10); // questions from before marks existed

            migrationBuilder.AddColumn<string>(
                name: "TestCases",
                table: "questions",
                type: "mediumtext",
                nullable: false)
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.AddColumn<int>(
                name: "InvigilatorId",
                table: "exams",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "PassPercent",
                table: "exams",
                type: "int",
                nullable: false,
                defaultValue: 40);

            migrationBuilder.AddColumn<DateTime>(
                name: "ResultsPublishedAt",
                table: "exams",
                type: "datetime(6)",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "ResultsPublishedBy",
                table: "exams",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "RoomId",
                table: "exams",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "SubjectId",
                table: "exams",
                type: "int",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "grades",
                columns: table => new
                {
                    AttemptId = table.Column<int>(type: "int", nullable: false),
                    MaxMarks = table.Column<int>(type: "int", nullable: false),
                    AutoMarks = table.Column<decimal>(type: "decimal(6,2)", precision: 6, scale: 2, nullable: true),
                    ManualMarks = table.Column<decimal>(type: "decimal(6,2)", precision: 6, scale: 2, nullable: true),
                    Comment = table.Column<string>(type: "varchar(2000)", maxLength: 2000, nullable: true)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    Results = table.Column<string>(type: "mediumtext", nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    AutoGradedAt = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    GradedBy = table.Column<int>(type: "int", nullable: true),
                    GradedAt = table.Column<DateTime>(type: "datetime(6)", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_grades", x => x.AttemptId);
                    table.ForeignKey(
                        name: "FK_grades_attempts_AttemptId",
                        column: x => x.AttemptId,
                        principalTable: "attempts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "notifications",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("MySql:ValueGenerationStrategy", MySqlValueGenerationStrategy.IdentityColumn),
                    UserId = table.Column<int>(type: "int", nullable: false),
                    Kind = table.Column<string>(type: "varchar(32)", maxLength: 32, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    Title = table.Column<string>(type: "varchar(200)", maxLength: 200, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    Body = table.Column<string>(type: "varchar(500)", maxLength: 500, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    Link = table.Column<string>(type: "varchar(200)", maxLength: 200, nullable: true)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    CreatedAt = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    ReadAt = table.Column<DateTime>(type: "datetime(6)", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_notifications", x => x.Id);
                    table.ForeignKey(
                        name: "FK_notifications_users_UserId",
                        column: x => x.UserId,
                        principalTable: "users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "rooms",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("MySql:ValueGenerationStrategy", MySqlValueGenerationStrategy.IdentityColumn),
                    Capacity = table.Column<int>(type: "int", nullable: true),
                    Name = table.Column<string>(type: "varchar(100)", maxLength: 100, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_rooms", x => x.Id);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "subjects",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("MySql:ValueGenerationStrategy", MySqlValueGenerationStrategy.IdentityColumn),
                    Name = table.Column<string>(type: "varchar(100)", maxLength: 100, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_subjects", x => x.Id);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "bank_questions",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("MySql:ValueGenerationStrategy", MySqlValueGenerationStrategy.IdentityColumn),
                    Title = table.Column<string>(type: "varchar(200)", maxLength: 200, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    Text = table.Column<string>(type: "text", nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    BranchId = table.Column<int>(type: "int", nullable: false),
                    SubjectId = table.Column<int>(type: "int", nullable: true),
                    Difficulty = table.Column<string>(type: "varchar(16)", maxLength: 16, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    Marks = table.Column<int>(type: "int", nullable: false),
                    TestCases = table.Column<string>(type: "mediumtext", nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    OwnerId = table.Column<int>(type: "int", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime(6)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bank_questions", x => x.Id);
                    table.ForeignKey(
                        name: "FK_bank_questions_branches_BranchId",
                        column: x => x.BranchId,
                        principalTable: "branches",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_bank_questions_subjects_SubjectId",
                        column: x => x.SubjectId,
                        principalTable: "subjects",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_bank_questions_users_OwnerId",
                        column: x => x.OwnerId,
                        principalTable: "users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_questions_BankQuestionId",
                table: "questions",
                column: "BankQuestionId");

            migrationBuilder.CreateIndex(
                name: "IX_exams_InvigilatorId",
                table: "exams",
                column: "InvigilatorId");

            migrationBuilder.CreateIndex(
                name: "IX_exams_RoomId",
                table: "exams",
                column: "RoomId");

            migrationBuilder.CreateIndex(
                name: "IX_exams_SubjectId",
                table: "exams",
                column: "SubjectId");

            migrationBuilder.CreateIndex(
                name: "IX_bank_questions_BranchId",
                table: "bank_questions",
                column: "BranchId");

            migrationBuilder.CreateIndex(
                name: "IX_bank_questions_OwnerId",
                table: "bank_questions",
                column: "OwnerId");

            migrationBuilder.CreateIndex(
                name: "IX_bank_questions_SubjectId",
                table: "bank_questions",
                column: "SubjectId");

            migrationBuilder.CreateIndex(
                name: "IX_notifications_UserId_CreatedAt",
                table: "notifications",
                columns: new[] { "UserId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_rooms_Name",
                table: "rooms",
                column: "Name",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_subjects_Name",
                table: "subjects",
                column: "Name",
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_exams_rooms_RoomId",
                table: "exams",
                column: "RoomId",
                principalTable: "rooms",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_exams_subjects_SubjectId",
                table: "exams",
                column: "SubjectId",
                principalTable: "subjects",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_exams_users_InvigilatorId",
                table: "exams",
                column: "InvigilatorId",
                principalTable: "users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_questions_bank_questions_BankQuestionId",
                table: "questions",
                column: "BankQuestionId",
                principalTable: "bank_questions",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);

            // Existing colleges get the new permissions on the roles they were seeded with (a new database seeds them itself;
            // Super Admin is topped up at startup). Roles the college renamed or created are theirs to edit.
            foreach (var capability in new[] { "ManageQuestionBank", "GradeAttempts", "PublishResults" })
                migrationBuilder.Sql($"""
                    INSERT IGNORE INTO role_capabilities (RoleId, Capability, Reach)
                    SELECT Id, '{capability}', IF(Name = 'Faculty', 'OwnOnly', 'InScope') FROM roles
                    WHERE Name IN ('Principal', 'Exam Controller', 'HOD', 'Sub-HOD', 'Faculty');
                    """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_exams_rooms_RoomId",
                table: "exams");

            migrationBuilder.DropForeignKey(
                name: "FK_exams_subjects_SubjectId",
                table: "exams");

            migrationBuilder.DropForeignKey(
                name: "FK_exams_users_InvigilatorId",
                table: "exams");

            migrationBuilder.DropForeignKey(
                name: "FK_questions_bank_questions_BankQuestionId",
                table: "questions");

            migrationBuilder.DropTable(
                name: "bank_questions");

            migrationBuilder.DropTable(
                name: "grades");

            migrationBuilder.DropTable(
                name: "notifications");

            migrationBuilder.DropTable(
                name: "rooms");

            migrationBuilder.DropTable(
                name: "subjects");

            migrationBuilder.DropIndex(
                name: "IX_questions_BankQuestionId",
                table: "questions");

            migrationBuilder.DropIndex(
                name: "IX_exams_InvigilatorId",
                table: "exams");

            migrationBuilder.DropIndex(
                name: "IX_exams_RoomId",
                table: "exams");

            migrationBuilder.DropIndex(
                name: "IX_exams_SubjectId",
                table: "exams");

            migrationBuilder.DropColumn(
                name: "BankQuestionId",
                table: "questions");

            migrationBuilder.DropColumn(
                name: "Marks",
                table: "questions");

            migrationBuilder.DropColumn(
                name: "TestCases",
                table: "questions");

            migrationBuilder.DropColumn(
                name: "InvigilatorId",
                table: "exams");

            migrationBuilder.DropColumn(
                name: "PassPercent",
                table: "exams");

            migrationBuilder.DropColumn(
                name: "ResultsPublishedAt",
                table: "exams");

            migrationBuilder.DropColumn(
                name: "ResultsPublishedBy",
                table: "exams");

            migrationBuilder.DropColumn(
                name: "RoomId",
                table: "exams");

            migrationBuilder.DropColumn(
                name: "SubjectId",
                table: "exams");
        }
    }
}
