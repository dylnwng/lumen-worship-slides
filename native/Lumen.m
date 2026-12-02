// Lumen.m — the native shell.
//
// Two windows of its own: the operator console, and an output window that
// puts itself on the projector. No browser, no dragging a window between
// screens, no pressing F for fullscreen.
//
// This only works because the output screen now takes its state from the
// server rather than from the window that opened it, so these two web views
// never need to talk to each other.
//
// Objective-C rather than Swift because this machine's Command Line Tools
// ship a duplicated Swift module map that stops swiftc dead; clang is fine.

#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

static NSString *LumenBaseURLString(void) {
    // The server writes down the port it settled on.
    NSString *portFile = [NSHomeDirectory()
        stringByAppendingPathComponent:@"Library/Application Support/Lumen/port"];
    NSString *text = [NSString stringWithContentsOfFile:portFile
                                               encoding:NSUTF8StringEncoding
                                                  error:nil];
    NSString *port = [text stringByTrimmingCharactersInSet:
                      [NSCharacterSet whitespaceAndNewlineCharacterSet]];
    if (port.length == 0) port = @"8731";
    return [NSString stringWithFormat:@"http://localhost:%@/", port];
}

static WKWebView *LumenMakeWebView(void) {
    WKWebViewConfiguration *config = [[WKWebViewConfiguration alloc] init];
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    [config.preferences setValue:@YES forKey:@"developerExtrasEnabled"];

    // Let the page know, so it can describe the output screen correctly
    // rather than talking about pop-ups and dragging windows.
    WKUserScript *flag = [[WKUserScript alloc]
        initWithSource:@"window.__lumenNative = true;"
         injectionTime:WKUserScriptInjectionTimeAtDocumentStart
      forMainFrameOnly:NO];
    [config.userContentController addUserScript:flag];

    WKWebView *view = [[WKWebView alloc] initWithFrame:NSZeroRect configuration:config];
    view.allowsBackForwardNavigationGestures = NO;
    [view setValue:@NO forKey:@"drawsBackground"];
    return view;
}

@interface LumenDelegate : NSObject <NSApplicationDelegate, WKUIDelegate>
@property (strong) NSWindow *consoleWindow;
@property (strong) NSWindow *outputWindow;
@property (strong) WKWebView *console;
@property (strong) WKWebView *output;
@property (strong) NSWindow *stageWindow;
@property (strong) WKWebView *stage;
@end

@implementation LumenDelegate

- (void)applicationDidFinishLaunching:(NSNotification *)note {
    [self buildMenu];

    NSString *base = LumenBaseURLString();

    self.console = LumenMakeWebView();
    self.console.UIDelegate = self;
    self.consoleWindow = [[NSWindow alloc]
        initWithContentRect:NSMakeRect(0, 0, 1440, 900)
                  styleMask:(NSWindowStyleMaskTitled | NSWindowStyleMaskClosable |
                             NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable)
                    backing:NSBackingStoreBuffered
                      defer:NO];
    self.consoleWindow.title = @"Lumen";
    self.consoleWindow.contentView = self.console;
    [self.consoleWindow center];
    [self.consoleWindow setFrameAutosaveName:@"LumenConsole"];
    [self.consoleWindow makeKeyAndOrderFront:nil];

    [self.console loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:base]]];
    [NSApp activateIgnoringOtherApps:YES];
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app {
    return YES;
}

#pragma mark - the projector

/* The screen the console is NOT on. With a single display we still open the
   window, so it can be checked before Sunday rather than during it. */
- (NSScreen *)projectorScreen {
    NSArray<NSScreen *> *screens = [NSScreen screens];
    if (screens.count < 2) return screens.firstObject;
    NSScreen *consoleScreen = self.consoleWindow.screen ?: screens.firstObject;
    for (NSScreen *s in screens) {
        if (![s isEqual:consoleScreen]) return s;
    }
    return screens.lastObject;
}

- (void)toggleOutput:(id)sender {
    if (self.outputWindow) {
        [self.outputWindow close];
        self.outputWindow = nil;
        self.output = nil;
        return;
    }

    NSScreen *screen = [self projectorScreen];
    NSRect frame = screen ? screen.frame : NSMakeRect(0, 0, 1280, 720);

    self.output = LumenMakeWebView();
    self.output.UIDelegate = self;
    NSWindow *window = [[NSWindow alloc] initWithContentRect:frame
                                                   styleMask:NSWindowStyleMaskBorderless
                                                     backing:NSBackingStoreBuffered
                                                       defer:NO];
    window.contentView = self.output;
    window.backgroundColor = [NSColor blackColor];
    window.releasedWhenClosed = NO;
    window.collectionBehavior = (NSWindowCollectionBehaviorFullScreenPrimary |
                                 NSWindowCollectionBehaviorCanJoinAllSpaces);
    [window setFrame:frame display:YES];
    [window makeKeyAndOrderFront:nil];

    NSString *url = [LumenBaseURLString() stringByAppendingString:@"audience.html"];
    [self.output loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:url]]];

    self.outputWindow = window;

    // Fill the projector without anyone having to do anything.
    if ([NSScreen screens].count > 1) {
        [window toggleFullScreen:nil];
    }
}

#pragma mark - what a plain web view ignores

/* Without these a WKWebView silently drops window.open, alert, confirm,
   prompt and file pickers. The page uses all of them, so leaving them out
   left buttons that looked fine and did nothing. */

- (WKWebView *)webView:(WKWebView *)webView
    createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration
               forNavigationAction:(WKNavigationAction *)navigationAction
                    windowFeatures:(WKWindowFeatures *)windowFeatures {
    NSURL *url = navigationAction.request.URL;
    if (!url) return nil;

    BOOL local = [url.host isEqualToString:@"localhost"] || [url.host isEqualToString:@"127.0.0.1"];
    if (local && [url.path rangeOfString:@"audience"].location != NSNotFound) {
        [self toggleOutput:nil];
        return nil;
    }
    if (local && [url.path rangeOfString:@"stage"].location != NSNotFound) {
        [self toggleStage:nil];
        return nil;
    }
    // Anything else — SongSelect, say — belongs in the real browser.
    [[NSWorkspace sharedWorkspace] openURL:url];
    return nil;
}

- (void)webView:(WKWebView *)webView runJavaScriptAlertPanelWithMessage:(NSString *)message
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(void))completionHandler {
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = @"Lumen";
    alert.informativeText = message;
    [alert addButtonWithTitle:@"OK"];
    [alert beginSheetModalForWindow:webView.window completionHandler:^(NSModalResponse r) {
        completionHandler();
    }];
}

- (void)webView:(WKWebView *)webView runJavaScriptConfirmPanelWithMessage:(NSString *)message
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))completionHandler {
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = @"Lumen";
    alert.informativeText = message;
    [alert addButtonWithTitle:@"OK"];
    [alert addButtonWithTitle:@"Cancel"];
    [alert beginSheetModalForWindow:webView.window completionHandler:^(NSModalResponse r) {
        completionHandler(r == NSAlertFirstButtonReturn);
    }];
}

- (void)webView:(WKWebView *)webView runJavaScriptTextInputPanelWithPrompt:(NSString *)prompt
    defaultText:(NSString *)defaultText initiatedByFrame:(WKFrameInfo *)frame
    completionHandler:(void (^)(NSString *))completionHandler {
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = @"Lumen";
    alert.informativeText = prompt;
    [alert addButtonWithTitle:@"OK"];
    [alert addButtonWithTitle:@"Cancel"];

    NSTextField *field = [[NSTextField alloc] initWithFrame:NSMakeRect(0, 0, 280, 24)];
    field.stringValue = defaultText ?: @"";
    alert.accessoryView = field;

    [alert beginSheetModalForWindow:webView.window completionHandler:^(NSModalResponse r) {
        completionHandler(r == NSAlertFirstButtonReturn ? field.stringValue : nil);
    }];
    [field becomeFirstResponder];
}

- (void)webView:(WKWebView *)webView runOpenPanelWithParameters:(WKOpenPanelParameters *)parameters
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))completionHandler {
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection;
    panel.canChooseDirectories = NO;
    panel.canChooseFiles = YES;
    [panel beginSheetModalForWindow:webView.window completionHandler:^(NSModalResponse r) {
        completionHandler(r == NSModalResponseOK ? panel.URLs : nil);
    }];
}

#pragma mark - stage display

- (void)toggleStage:(id)sender {
    if (self.stageWindow) {
        [self.stageWindow close];
        self.stageWindow = nil;
        self.stage = nil;
        return;
    }
    self.stage = LumenMakeWebView();
    self.stage.UIDelegate = self;
    NSWindow *window = [[NSWindow alloc]
        initWithContentRect:NSMakeRect(0, 0, 1100, 620)
                  styleMask:(NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable)
                    backing:NSBackingStoreBuffered defer:NO];
    window.title = @"Stage display";
    window.contentView = self.stage;
    window.releasedWhenClosed = NO;
    [window center];
    [window makeKeyAndOrderFront:nil];
    NSString *url = [LumenBaseURLString() stringByAppendingString:@"stage.html"];
    [self.stage loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:url]]];
    self.stageWindow = window;
}

- (void)reloadAll:(id)sender {
    [self.console reload];
    [self.output reload];
    [self.stage reload];
}

#pragma mark - menu

- (void)buildMenu {
    NSMenu *main = [[NSMenu alloc] init];

    NSMenuItem *appItem = [[NSMenuItem alloc] init];
    NSMenu *appMenu = [[NSMenu alloc] init];
    [appMenu addItemWithTitle:@"Hide Lumen" action:@selector(hide:) keyEquivalent:@"h"];
    [appMenu addItem:[NSMenuItem separatorItem]];
    [appMenu addItemWithTitle:@"Quit Lumen" action:@selector(terminate:) keyEquivalent:@"q"];
    appItem.submenu = appMenu;
    [main addItem:appItem];

    NSMenuItem *screenItem = [[NSMenuItem alloc] init];
    NSMenu *screenMenu = [[NSMenu alloc] initWithTitle:@"Screen"];
    NSMenuItem *toggle = [[NSMenuItem alloc] initWithTitle:@"Output Screen"
                                                    action:@selector(toggleOutput:)
                                             keyEquivalent:@"o"];
    toggle.keyEquivalentModifierMask = NSEventModifierFlagCommand | NSEventModifierFlagShift;
    toggle.target = self;
    [screenMenu addItem:toggle];

    NSMenuItem *reloadItem = [[NSMenuItem alloc] initWithTitle:@"Reload"
                                                        action:@selector(reloadAll:)
                                                 keyEquivalent:@"r"];
    reloadItem.target = self;
    NSMenuItem *stageItem = [[NSMenuItem alloc] initWithTitle:@"Stage Display"
                                                        action:@selector(toggleStage:)
                                                 keyEquivalent:@"s"];
    stageItem.keyEquivalentModifierMask = NSEventModifierFlagCommand | NSEventModifierFlagShift;
    stageItem.target = self;
    [screenMenu addItem:stageItem];
    [screenMenu addItem:reloadItem];
    screenItem.submenu = screenMenu;
    [main addItem:screenItem];

    NSMenuItem *editItem = [[NSMenuItem alloc] init];
    NSMenu *editMenu = [[NSMenu alloc] initWithTitle:@"Edit"];
    [editMenu addItemWithTitle:@"Cut" action:@selector(cut:) keyEquivalent:@"x"];
    [editMenu addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"];
    [editMenu addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@"v"];
    [editMenu addItemWithTitle:@"Select All" action:@selector(selectAll:) keyEquivalent:@"a"];
    editItem.submenu = editMenu;
    [main addItem:editItem];

    NSApp.mainMenu = main;
}

@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        LumenDelegate *delegate = [[LumenDelegate alloc] init];
        app.delegate = delegate;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        // keep the delegate alive for the life of the process
        CFRetain((__bridge CFTypeRef)delegate);
        [app run];
    }
    return 0;
}
