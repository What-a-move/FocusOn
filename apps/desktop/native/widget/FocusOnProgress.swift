import Foundation
import SwiftUI
import WidgetKit

private struct ProgressEntry: TimelineEntry {
    let date: Date
    let progress: ProgressSnapshot?
}

private struct ProgressProvider: TimelineProvider {
    func placeholder(in context: Context) -> ProgressEntry {
        let now = Date()
        return ProgressEntry(date: now, progress: ProgressSnapshot(
            date: ProgressSnapshot.localDay(now),
            today: .init(totalActiveMs: 1_920_000, dailyTargetMs: 3_600_000, achieved: false),
            week: .init(totalActiveMs: 9_600_000, weeklyTargetMs: 18_000_000),
            streak: .init(currentDays: 3, longestDays: 3)
        ))
    }

    func getSnapshot(in context: Context, completion: @escaping (ProgressEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : currentEntry())
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<ProgressEntry>) -> Void) {
        let current = currentEntry()
        let midnight = Calendar.current.dateInterval(of: .day, for: current.date)?.end
            ?? current.date.addingTimeInterval(3600)
        let expired = ProgressEntry(date: midnight, progress: current.progress)
        completion(Timeline(entries: [current, expired], policy: .after(midnight)))
    }

    private func currentEntry() -> ProgressEntry {
        let now = Date()
        let progress: ProgressSnapshot? = {
            guard let group = Bundle.main.object(forInfoDictionaryKey: "FocusOnWidgetAppGroup") as? String,
                  !group.isEmpty,
                  let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group),
                  let data = try? Data(contentsOf: container.appendingPathComponent(ProgressSnapshot.fileName))
            else { return nil }
            return try? JSONDecoder().decode(ProgressSnapshot.self, from: data)
        }()
        return ProgressEntry(date: now, progress: progress)
    }
}

private struct FocusOnProgressView: View {
    @Environment(\.widgetFamily) private var family
    let entry: ProgressEntry
    private let gold = Color(red: 0.77, green: 0.53, blue: 0.33)

    var body: some View {
        Group {
            if let data = entry.progress, data.isCurrent(on: entry.date) {
                HStack(spacing: 14) {
                    VStack(alignment: .leading, spacing: 7) {
                        target("오늘", total: data.today.totalActiveMs, goal: data.today.dailyTargetMs,
                               achieved: data.today.achieved ?? (data.today.totalActiveMs >= data.today.dailyTargetMs))
                        if let streak = data.streak, streak.currentDays > 0 {
                            Text("\(streak.currentDays)일 연속").font(.caption.weight(.semibold))
                        }
                        Spacer(minLength: 0)
                    }
                    if family == .systemMedium {
                        Divider()
                        VStack(alignment: .leading, spacing: 7) {
                            if let goal = data.week.weeklyTargetMs, goal > 0 {
                                target("이번 주", total: data.week.totalActiveMs, goal: goal)
                            } else {
                                Text("이번 주 \(duration(data.week.totalActiveMs))")
                                    .font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                            }
                            Spacer(minLength: 0)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .privacySensitive()
            } else if let day = entry.progress?.recordDayLabel {
                appPrompt("마지막 기록 \(day)", message: "앱을 열면 오늘 기록이 보여요")
                    .privacySensitive()
            } else {
                appPrompt("FocusOn", message: "앱을 열어 주세요")
            }
        }
        .containerBackground(.background, for: .widget)
    }

    private func appPrompt(_ title: String, message: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.headline)
            Text(message).font(.caption)
            Spacer(minLength: 0)
        }
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func target(_ label: String, total: Int, goal: Int, achieved: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            Text(duration(total))
                .font(.system(size: 23, weight: .bold, design: .rounded))
                .monospacedDigit().lineLimit(1).minimumScaleFactor(0.8)
            if goal > 0 {
                Text(achieved ? "하루 목표 달성" : "목표 \(duration(goal))")
                    .font(.caption2).foregroundStyle(.secondary)
                ProgressView(value: Double(max(0, min(total, goal))), total: Double(goal))
                    .progressViewStyle(GoalProgressBar(fill: gold))
                    .accessibilityLabel("\(label) 집중 목표 진행률")
                    .accessibilityValue("\(Int(Double(max(0, min(total, goal))) / Double(goal) * 100))%")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func duration(_ milliseconds: Int) -> String {
        let minutes = milliseconds / 60_000
        guard minutes >= 60 else { return "\(minutes)분" }
        let remainder = minutes % 60
        return remainder == 0 ? "\(minutes / 60)시간" : "\(minutes / 60)시간 \(remainder)분"
    }
}

private struct GoalProgressBar: ProgressViewStyle {
    let fill: Color

    func makeBody(configuration: Configuration) -> some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(.secondary.opacity(0.25))
                Capsule().fill(fill)
                    .frame(width: proxy.size.width * (configuration.fractionCompleted ?? 0))
            }
        }
        .frame(height: 6)
    }
}

@main
struct FocusOnProgressWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: ProgressSnapshot.kind, provider: ProgressProvider()) { entry in
            FocusOnProgressView(entry: entry)
                .widgetURL(URL(string: "focuson://progress"))
        }
        .configurationDisplayName("집중 목표")
        .description("오늘과 이번 주의 집중 시간과 목표 진행을 보여 줍니다.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
