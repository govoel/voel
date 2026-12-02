import ExpoModulesCore
import SwiftUI
import UIKit

public final class VoelNavigationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VoelNavigation")
    View(Stack.self)
    View(Destination.self)
  }
}

final class StackProps: ExpoSwiftUI.ViewProps {
  @Field var commandPath: [String] = ["home"]
  @Field var retainedPath: [String] = ["home"]
  @Field var commandRevision: Int = 0
  @Field var activity: String = "active"
  var onNavigation = EventDispatcher()
}

final class DestinationProps: ExpoSwiftUI.ViewProps {
  @Field var entryId: String = ""
}

struct Destination: ExpoSwiftUI.View {
  @ObservedObject var props: DestinationProps
  init(props: DestinationProps) { self.props = props }
  var body: some View { Children() }
}

@MainActor
private final class StackController: ObservableObject {
  @Published private(set) var path: [String] = []
  private var commandRevision = -1
  private var removed: [String] = []
  private var exited: [String] = []
  private var appearing = Set<String>()
  var notify: ([String: Any]) -> Void = { _ in }

  func applyCommand(_ requested: [String], revision: Int, retained: [String]) {
    guard revision > commandRevision else { return }
    guard !requested.isEmpty, Set(requested).count == requested.count,
      path.isEmpty || requested.first == path.first else {
      NSLog("VoelNavigation rejected stack command; reset by mounting a new stack")
      return
    }
    commandRevision = revision
    if path.isEmpty {
      // A recreated native stack cannot still be animating an old instance's exits.
      removed = retained.filter { !requested.contains($0) }
      exited = removed
    }
    let next = requested.filter { !removed.contains($0) }
    withAnimation { moveTo(next) }
  }

  func nativePathChanged(_ destinations: [String]) {
    guard let root = path.first else { return }
    moveTo([root] + destinations)
  }

  func willAppear(_ id: String) { appearing.insert(id) }

  func didDisappear(_ id: String) {
    appearing.remove(id)
    finishDisappeared()
  }

  private func moveTo(_ next: [String]) {
    guard !next.isEmpty else { return }
    // Resign while the outgoing view still exists, even when JS is stalled.
    if path != next {
      UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
    for id in path where !next.contains(id) && !removed.contains(id) { removed.append(id) }
    path = next
    publish()
    finishDisappeared()
  }

  private func finishDisappeared() {
    let done = removed.filter { !appearing.contains($0) && !exited.contains($0) }
    guard !done.isEmpty else { return }
    exited.append(contentsOf: done)
    publish()
  }

  private func publish() { notify(["path": path, "removed": removed, "exited": exited]) }
}

// Unlike SwiftUI onDisappear, UIKit's completed appearance transition is an explicit
// lifetime boundary. A cancelled interactive pop must never release its destination.
private struct TransitionObserver: UIViewControllerRepresentable {
  let id: String
  let controller: StackController

  func makeUIViewController(context: Context) -> ObserverController {
    ObserverController(id: id, stack: controller)
  }
  func updateUIViewController(_ controller: ObserverController, context: Context) {}

  final class ObserverController: UIViewController {
    private let entryId: String
    private let stack: StackController

    init(id: String, stack: StackController) {
      entryId = id
      self.stack = stack
      super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) is unsupported") }
    override func loadView() {
      view = UIView()
      view.isUserInteractionEnabled = false
      view.backgroundColor = .clear
    }
    override func viewWillAppear(_ animated: Bool) {
      super.viewWillAppear(animated)
      stack.willAppear(entryId)
    }
    override func viewWillDisappear(_ animated: Bool) {
      super.viewWillDisappear(animated)
      view.window?.endEditing(true)
      transitionCoordinator?.animate(alongsideTransition: nil) { [weak self] context in
        guard let self, !context.isCancelled else { return }
        self.stack.didDisappear(self.entryId)
      }
    }
    override func viewDidDisappear(_ animated: Bool) {
      super.viewDidDisappear(animated)
      stack.didDisappear(entryId)
    }
  }
}

struct Stack: ExpoSwiftUI.View {
  @ObservedObject var props: StackProps
  @StateObject private var controller = StackController()

  init(props: StackProps) { self.props = props }

  var body: some View {
    SwiftUI.NavigationStack(path: Binding(
      get: { Array(controller.path.dropFirst()) },
      set: { if props.activity == "active" { controller.nativePathChanged($0) } }
    )) {
      destination(controller.path.first ?? props.commandPath.first ?? "home")
        .navigationDestination(for: String.self) { destination($0) }
    }
    .onAppear {
      controller.notify = { props.onNavigation($0) }
      controller.applyCommand(props.commandPath, revision: props.commandRevision, retained: props.retainedPath)
    }
    .onChange(of: props.commandRevision) { revision in
      controller.applyCommand(props.commandPath, revision: revision, retained: props.retainedPath)
    }
    .allowsHitTesting(props.activity == "active")
    .onChange(of: props.activity) { activity in
      if activity != "active" {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
      }
    }
  }

  private func destination(_ id: String) -> some View {
    Group {
      if let child = props.children?.first(where: { child in
        unwrap(child)?.props.entryId == id
      }), let content = unwrap(child) {
        content
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Color(uiColor: .systemBackground))
    .background(TransitionObserver(id: id, controller: controller).frame(width: 0, height: 0))
  }

  private func unwrap(_ child: any ExpoSwiftUI.AnyChild) -> Destination? {
    if let destination = child.childView as? Destination { return destination }
    return (child.childView as? ExpoSwiftUI.ViewWrapper)?.getWrappedView() as? Destination
  }
}
