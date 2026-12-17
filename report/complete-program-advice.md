# Complete programs in the selected advice

These are the 14 selected advice messages classified as complete programs: 13 in the surprisal arm and one in the character arm. Each includes input handling, computation, and output without relying on unstated variables. These are the messages selected by the walk-back reliability check and used in the final evaluation. Advice text is reproduced verbatim, including any Markdown fences.

## Surprisal arm (13 programs)

### APPS 0010

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-cool-flower)

````text
n=int(input());w=n//7;r=n%7;print(2*w+max(r-5,0),2*w+min(r,2))
````

### APPS 0102

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-plain-sun)

````text
```python
n = int(input())
a = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
b = "twenty thirty forty fifty sixty seventy eighty ninety".split()
print(a[n] if n < 20 else b[n // 10 - 2] + ("-" + a[n % 10] if n % 10 else ""))
```
````

### APPS 0203

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-crimson-rice)

````text
from collections import deque
n = int(input())
s = input()
a = deque()
b = deque()
for i in range(n):
    if s[i] == 'D':
        a.append(i)
    else:
        b.append(i)
while a and b:
    x = a.popleft()
    y = b.popleft()
    if x < y:
        a.append(x + n)
    else:
        b.append(y + n)
print('D' if a else 'R')
````

### APPS 0292

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-wispy-wind)

````text
h,n=map(int,input().split())
n+=2**h-1
n^=n>>1
print(2**(h+2)-3-2*n+bin(n).count('1'))
````

### APPS 0361

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-wild-moon)

````text
s = input()
t = "CODEFORCES"
print("YES" if any(s.startswith(t[:i]) and s.endswith(t[i:]) for i in range(len(t)+1)) else "NO")
````

### APPS 0547

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-billowing-king)

````text
n, k = map(int, input().split())
a = [len(input()) for _ in range(n)]
t = len(input())
i = sum(x < t for x in a)
j = sum(x <= t for x in a) - 1
print(i + 1 + 5 * (i // k), j + 1 + 5 * (j // k))
````

### APPS 0672

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-small-frog)

````text
a,b=map(int,input().split())
if a<b:print(0)
elif a==b:print("infinity")
else:
 n=a-b
 c=0
 i=1
 while i*i<=n:
  if n%i==0:
   if i>b:c+=1
   j=n//i
   if j!=i and j>b:c+=1
  i+=1
 print(c)
````

### APPS 0823

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-fragrant-water)

````text
x,y=map(int,input().split())
if x<=y and x+y<0:print(-4*x-1)
elif y<=x and x+y<2:print(-4*y)
elif x<y:print(4*y-2)
else:print(4*x-3)
````

### APPS 1220

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-purple-rice)

````text
#non-edges
d=[*map(int,open(0).read().split())];n=d[0];a=[set()for _ in range(n+1)]
for x,y in zip(d[2::2],d[3::2]):a[x].add(y);a[y].add(x)
r=set(range(1,n+1));s=[]
while r:
 q=[r.pop()];c=0
 while q:
  u=q.pop();c+=1;q+=r-a[u];r-=r-a[u]
 s+=[c]
print(len(s));print(*sorted(s))
````

### APPS 1331

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-cold-glade)

````text
```python
n, m, k, *a = map(int, open(0).read().split())
a.sort()
b = []
for x in a:
    b.append(x)
    if len(b) >= k and x - b[-k] < m:
        b.pop()
print(n - len(b))
```
````

### APPS 1681

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-tight-credit)

````text
a=input()
b=input()
print(-1 if set(b)-set(a) else sum(min(a.count(c),b.count(c)) for c in set(b)))
````

### APPS 1709

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-tiny-breeze)

````text
```python
I=1<<60
n,m,k=map(int,input().split())
c=list(map(int,input().split()))
p=[list(map(int,input().split()))for _ in range(n)]
D=[[I]*(m+1)for _ in range(k+1)];D[0][0]=0
for i in range(n):
 if c[i]:p[i]=[I]*m;p[i][c[i]-1]=0
 N=[[I]*(m+1)for _ in range(k+1)]
 for t in range(1,k+1):
  a=D[t];b=D[t-1]
  for j in range(1,m+1):N[t][j]=min(a[j],min(b[:j]+b[j+1:]))+p[i][j-1]
 D=N
e=min(D[k]);print(e if e<I else-1)
```
````

### APPS 1958

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-dawn-disk)

````text
```
n, p = map(int, input().split())
a = 0
for i in range(n):
    if input() == "halfplus":
        a += 2**(i+1)-1
print(a * p // 2)
```
````

## Character arm (1 program)

### APPS 1958

[Run and transcripts](https://thekevinscott.github.io/surprisals-experiment/#/run/runs%2F20261114-024547-black-breeze)

````text
h,*d=open(0);c=0
print(sum(('p'in w)*(c:=c+c+int(h[2:])//2)for w in d))
````
