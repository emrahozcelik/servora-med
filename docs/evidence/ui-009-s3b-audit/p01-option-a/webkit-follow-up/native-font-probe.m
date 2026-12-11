#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>

@interface WKPreferences (FontProbe)
@property (nonatomic, setter=_setDefaultFontSize:) NSUInteger _defaultFontSize;
@end

@interface FontProbe : NSObject <WKNavigationDelegate>
@property (nonatomic) NSUInteger index;
@property (nonatomic, strong) WKWebView *webView;
- (void)run;
@end

@implementation FontProbe
- (void)run {
    if (self.index == 6) exit(0);
    NSUInteger size = self.index >= 4 ? 32 : 16;
    BOOL scaled = self.index == 2 || self.index == 3;
    NSString *unit = self.index % 2 ? @"em" : @"rem";
    WKWebViewConfiguration *configuration = [WKWebViewConfiguration new];
    configuration.websiteDataStore = [WKWebsiteDataStore nonPersistentDataStore];
    if (![configuration.preferences respondsToSelector:@selector(_setDefaultFontSize:)]) exit(2);
    configuration.preferences._defaultFontSize = size;
    self.webView = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 390, 540) configuration:configuration];
    self.webView.navigationDelegate = self;
    NSString *html = [NSString stringWithFormat:
      @"<!doctype html><style>html{%@scroll-padding:4.5%@ 0 6.5%@;}body{margin:0}button{display:block;margin-top:800px}div{height:800px;width:1rem}</style><button>Action</button><div></div>",
      scaled ? @"font-size:200%;" : @"", unit, unit];
    [self.webView loadHTMLString:html baseURL:nil];
}
- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation {
    NSString *script = @"(()=>{const cs=getComputedStyle(document.documentElement);const button=document.querySelector('button');button.scrollIntoView({block:'end'});return JSON.stringify({userAgent:navigator.userAgent,root:cs.fontSize,top:cs.scrollPaddingTop,bottom:cs.scrollPaddingBottom,childRem:getComputedStyle(document.querySelector('div')).width,actionBottom:button.getBoundingClientRect().bottom});})()";
    [webView evaluateJavaScript:script completionHandler:^(id result, NSError *error) {
        if (error || !result) { NSLog(@"%@", error); exit(3); }
        printf("case=%lu browserDefault=%lu css200=%d unit=%s %s\n", self.index, self.webView.configuration.preferences._defaultFontSize,
          self.index == 2 || self.index == 3, self.index % 2 ? "em" : "rem", [result UTF8String]);
        fflush(stdout);
        self.index++;
        [self run];
    }];
}
@end

int main() {
    @autoreleasepool {
        [NSApplication sharedApplication];
        FontProbe *probe = [FontProbe new];
        [probe run];
        [[NSRunLoop currentRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:20]];
        return 4;
    }
}
